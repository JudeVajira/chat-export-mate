//! Spenlio-compatible finance CSV. Reads a local Messages database through the upstream
//! ReagentX libraries and keeps only named business SMS senders.

use crate::{
    csv::{CsvExport, CsvWriter},
    runs::CancelFlag,
    support::{plural_suffix, resolve_path, to_string},
};
use chrono::{Days, Local, NaiveDate};
use crabapple::{
    backup::models::manifest::manifest_plist::ManifestData, error::BackupError, Authentication,
    Backup,
};
use imessage_database::{
    tables::{
        handle::Handle,
        messages::Message,
        table::{get_connection, Cacheable, Table, DEFAULT_PATH_IOS},
    },
    util::{
        dates::{get_offset, TIMESTAMP_FACTOR},
        dirs::default_db_path,
        query_context::QueryContext,
    },
};
use rusqlite::{Connection, MAIN_DB};
use std::{
    collections::{BTreeMap, HashMap, HashSet},
    fs,
    io::{ErrorKind, Read},
    path::{Path, PathBuf},
    rc::Rc,
};

const COMBINED_FILE: &str = "spenlio-sms-export.csv";
const BY_SENDER_FOLDER: &str = "spenlio-sms-export-by-sender";
/// Import contract with Spenlio. Do not rename or reorder.
const CSV_HEADER: [&str; 4] = ["sender", "received_at", "message_id", "message"];
const NO_ROWS_MESSAGE: &str = "No named business-sender SMS messages were found. Phone-number conversations, email senders, non-SMS messages, and your own sent messages are skipped for finance CSV output.";

/// Columns `Message::from_row` expects, in the order it reads them.
const MESSAGE_COLUMNS: [&str; 26] = [
    "rowid",
    "guid",
    "text",
    "service",
    "handle_id",
    "destination_caller_id",
    "subject",
    "date",
    "date_read",
    "date_delivered",
    "is_from_me",
    "is_read",
    "item_type",
    "other_handle",
    "share_status",
    "share_direction",
    "group_title",
    "group_action_type",
    "associated_message_guid",
    "associated_message_type",
    "balloon_bundle_id",
    "expressive_send_style_id",
    "thread_originator_guid",
    "thread_originator_part",
    "date_edited",
    "associated_message_emoji",
];

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum FinanceCsvLayout {
    Combined,
    BySender,
}

impl FinanceCsvLayout {
    pub fn from_request(layout: Option<&str>) -> Self {
        match layout {
            Some("spenlioBySender") => Self::BySender,
            _ => Self::Combined,
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::Combined => "Spenlio finance CSV",
            Self::BySender => "Spenlio CSV by sender",
        }
    }

    /// The file or folder this layout writes. An older one with the same name is replaced.
    pub fn output_name(self) -> &'static str {
        match self {
            Self::Combined => COMBINED_FILE,
            Self::BySender => BY_SENDER_FOLDER,
        }
    }
}

pub struct FinanceCsvRequest<'a> {
    pub platform: Option<&'a str>,
    pub source_path: Option<&'a str>,
    pub output_path: &'a str,
    pub layout: FinanceCsvLayout,
    pub filters: MessageFilters<'a>,
    pub backup_password: Option<&'a str>,
}

/// Dates are calendar days in local time and both ends are included.
#[derive(Default)]
pub struct MessageFilters<'a> {
    pub start_date: Option<&'a str>,
    pub end_date: Option<&'a str>,
    pub text: Option<&'a str>,
}

#[derive(Clone)]
struct FinanceMessage {
    sender: Rc<str>,
    received_at: String,
    message_id: String,
    message: String,
}

pub fn export_finance_csv(
    request: &FinanceCsvRequest,
    cancel: &CancelFlag,
    mut report: impl FnMut(&str),
) -> Result<CsvExport, String> {
    let db = open_messages_database(request, cancel, &mut report)?;
    cancel.check()?;

    report("Reading messages from business senders.");
    let messages = collect_finance_messages(&db, &request.filters, cancel)?;
    drop(db);

    report(&format!(
        "Writing {} message{}.",
        messages.len(),
        plural_suffix(messages.len())
    ));
    // The last moment to stop. After this the earlier file is replaced.
    cancel.check()?;
    write_finance_csv(&resolve_path(request.output_path), request.layout, messages)
}

fn open_messages_database(
    request: &FinanceCsvRequest,
    cancel: &CancelFlag,
    report: &mut impl FnMut(&str),
) -> Result<Connection, String> {
    let source_path = request.source_path.filter(|path| !path.trim().is_empty());

    match request.platform.unwrap_or("iOS") {
        "iOS" => {
            let backup_path = source_path
                .map(resolve_path)
                .ok_or("Choose the iPhone backup folder before exporting CSV.")?;
            open_iphone_backup(&backup_path, request.backup_password, cancel, report)
        }
        "macOS" => get_connection(&source_path.map_or_else(default_db_path, resolve_path))
            .map_err(to_string),
        _ => Err(
            "Structured CSV export needs a macOS Messages database or iPhone backup.".to_string(),
        ),
    }
}

fn open_iphone_backup(
    backup_path: &Path,
    password: Option<&str>,
    cancel: &CancelFlag,
    report: &mut impl FnMut(&str),
) -> Result<Connection, String> {
    let manifest = ManifestData::from_plist(backup_path.join("Manifest.plist"))
        .map_err(describe_backup_access_error)?;
    if !manifest.is_encrypted {
        report("Opening the iPhone backup.");
        return get_connection(&backup_path.join(DEFAULT_PATH_IOS)).map_err(to_string);
    }

    let password = password.filter(|password| !password.is_empty()).ok_or(
        "Encrypted backups need the backup password. The password is used only for this export and is not saved.",
    )?;

    report("Unlocking the encrypted backup. This can take a minute.");
    let backup = Backup::open(backup_path, &Authentication::Password(password.to_string()))
        .map_err(describe_backup_access_error)?;
    cancel.check()?;

    report("Decrypting the Messages database in memory.");
    decrypt_messages_database(&backup, cancel)
}

/// Loads the decrypted database straight into memory. It is never written to disk.
fn decrypt_messages_database(backup: &Backup, cancel: &CancelFlag) -> Result<Connection, String> {
    let (_, file_id) = DEFAULT_PATH_IOS.split_at(3);
    let file = backup
        .get_file(file_id)
        .map_err(describe_backup_access_error)?;
    let decrypted_database = backup
        .decrypt_entry_stream(&file)
        .map_err(describe_backup_access_error)?;
    let database_size = usize::try_from(file.metadata.size)
        .map_err(|_| "The decrypted Messages database is too large to load safely.".to_string())?;

    let mut db = Connection::open_in_memory().map_err(to_string)?;
    let loaded = db.deserialize_read_exact(
        MAIN_DB,
        RollbackJournalReader::new(cancel.guard_reader(decrypted_database)),
        database_size,
        true,
    );
    cancel.check()?;
    loaded.map_err(to_string)?;
    let _ = db.pragma_update(None, "query_only", "ON");
    let _ = db.pragma_update(None, "temp_store", "MEMORY");

    Ok(db)
}

/// iPhones keep this database in write-ahead mode, which SQLite can't open from memory. Bytes 18
/// and 19 of the file say which mode it is in, and a backup has no pending writes to lose.
struct RollbackJournalReader<R> {
    inner: R,
    position: usize,
}

impl<R: Read> RollbackJournalReader<R> {
    fn new(inner: R) -> Self {
        Self { inner, position: 0 }
    }
}

impl<R: Read> Read for RollbackJournalReader<R> {
    fn read(&mut self, buffer: &mut [u8]) -> std::io::Result<usize> {
        let length = self.inner.read(buffer)?;
        for offset in [18, 19] {
            if (self.position..self.position + length).contains(&offset) {
                buffer[offset - self.position] = 1;
            }
        }
        self.position += length;
        Ok(length)
    }
}

fn describe_backup_access_error(error: BackupError) -> String {
    match error {
        // Unlocking writes a file, which can fail without anything being wrong with the password.
        BackupError::Crypto(cause) if cause.contains("os error") => cause,
        BackupError::PasswordOrKeyIncorrect
        | BackupError::PasswordOrKeyRequired
        | BackupError::Crypto(_) => {
            "The backup password did not work, or the backup could not be unlocked. Re-enter the password and try again."
                .to_string()
        }
        other => other.to_string(),
    }
}

fn collect_finance_messages(
    db: &Connection,
    filters: &MessageFilters,
    cancel: &CancelFlag,
) -> Result<Vec<FinanceMessage>, String> {
    let senders = business_senders(db)?;
    if senders.is_empty() {
        return Err(NO_ROWS_MESSAGE.to_string());
    }

    let query = finance_message_query(db, &senders, &date_bounds(filters)?)?;
    let mut statement = db.prepare(&query).map_err(to_string)?;
    let text_filter = filters
        .text
        .map(|text| text.trim().to_lowercase())
        .filter(|text| !text.is_empty());
    let offset = get_offset();
    let mut messages: Vec<FinanceMessage> = Vec::new();

    for message in Message::rows(&mut statement, []).map_err(to_string)? {
        cancel.check()?;
        let mut message = message.map_err(to_string)?;
        let Some(sender) = senders.get(&message.handle_id) else {
            continue;
        };
        let text = message_text(db, &mut message);
        if text.is_empty() {
            continue;
        }
        if let Some(filter) = &text_filter {
            if !sender.to_lowercase().contains(filter) && !text.to_lowercase().contains(filter) {
                continue;
            }
        }

        messages.push(FinanceMessage {
            sender: Rc::clone(sender),
            received_at: message
                .date(offset)
                .map(|date| date.format("%Y-%m-%dT%H:%M:%S%.3f%:z").to_string())
                .map_err(to_string)?,
            message_id: message_id(&message, messages.len()),
            message: text,
        });
    }

    if messages.is_empty() {
        return Err(NO_ROWS_MESSAGE.to_string());
    }

    Ok(messages)
}

/// Every handle that has messages and looks like a business, with its display name.
fn business_senders(db: &Connection) -> Result<HashMap<Option<i32>, Rc<str>>, String> {
    let names = Handle::cache(db).map_err(to_string)?;
    let mut statement = db
        .prepare("SELECT DISTINCT handle_id FROM message")
        .map_err(to_string)?;
    let handle_ids = statement
        .query_map([], |row| row.get::<_, Option<i32>>(0))
        .map_err(to_string)?;

    let mut senders = HashMap::new();
    for handle_id in handle_ids {
        let handle_id = handle_id.map_err(to_string)?;
        let name = handle_id
            .and_then(|id| names.get(&id))
            .map_or("Unknown", String::as_str);
        if is_business_sms_sender(name) {
            senders.insert(handle_id, Rc::from(name));
        }
    }

    Ok(senders)
}

/// Selects only received SMS/RCS messages from the given senders, oldest first.
///
/// Upstream's `Message::stream_rows` joins chats and counts attachments and replies for every
/// message on the phone. None of that reaches the finance CSV, so this query leaves it out and
/// lets SQLite use the handle index. Rows are still decoded by upstream's `Message::from_row`.
fn finance_message_query(
    db: &Connection,
    senders: &HashMap<Option<i32>, Rc<str>>,
    dates: &QueryContext,
) -> Result<String, String> {
    let available_columns = message_table_columns(db)?;
    let columns = MESSAGE_COLUMNS
        .iter()
        .map(|column| {
            // Older iOS versions do not have every column.
            if available_columns.contains(*column) {
                format!("m.{column}")
            } else {
                format!("NULL AS {column}")
            }
        })
        .collect::<Vec<_>>()
        .join(", ");

    let handle_ids = senders
        .keys()
        .flatten()
        .map(i32::to_string)
        .collect::<Vec<_>>()
        .join(", ");
    let sender_filter = if senders.contains_key(&None) {
        format!("(m.handle_id IN ({handle_ids}) OR m.handle_id IS NULL)")
    } else {
        format!("m.handle_id IN ({handle_ids})")
    };

    let mut query = format!(
        "SELECT {columns}, NULL AS chat_id, 0 AS num_attachments, NULL AS deleted_from, 0 AS num_replies \
         FROM message AS m \
         WHERE {sender_filter} AND m.is_from_me = 0 AND TRIM(m.service) IN ('SMS', 'RCS', 'rcs')"
    );
    if let Some(start) = dates.start {
        query.push_str(&format!(" AND m.date >= {start}"));
    }
    if let Some(end) = dates.end {
        query.push_str(&format!(" AND m.date < {end}"));
    }
    query.push_str(" ORDER BY m.date, m.rowid");

    Ok(query)
}

fn message_table_columns(db: &Connection) -> Result<HashSet<String>, String> {
    let mut statement = db
        .prepare("SELECT LOWER(name) FROM pragma_table_info('message')")
        .map_err(to_string)?;
    let mut columns = statement
        .query_map([], |row| row.get(0))
        .map_err(to_string)?
        .collect::<Result<HashSet<String>, _>>()
        .map_err(to_string)?;
    columns.insert("rowid".to_string());
    Ok(columns)
}

/// The app promises that the first and the last day are both included, so the end is the start of
/// the day after. Upstream's own date filter would drop the whole last day, and refuses days that
/// have no midnight.
fn date_bounds(filters: &MessageFilters) -> Result<QueryContext, String> {
    let bound = |date: Option<&str>, name: &str, days_later: u64| {
        date.filter(|date| !date.is_empty())
            .map(|date| {
                NaiveDate::parse_from_str(date, "%Y-%m-%d")
                    .ok()
                    .and_then(|day| day.checked_add_days(Days::new(days_later)))
                    .and_then(start_of_day)
                    .ok_or_else(|| format!("Invalid {name} date: {date}"))
            })
            .transpose()
    };

    Ok(QueryContext {
        start: bound(filters.start_date, "start", 0)?,
        end: bound(filters.end_date, "end", 1)?,
        ..QueryContext::default()
    })
}

/// In the time format of the Messages database. Where clocks go forward at midnight, the day
/// starts a little later.
fn start_of_day(day: NaiveDate) -> Option<i64> {
    let start = (0..24 * 4).find_map(|quarter| {
        day.and_hms_opt(quarter / 4, quarter % 4 * 15, 0)?
            .and_local_timezone(Local)
            .earliest()
    })?;
    Some(start.timestamp_nanos_opt()? - get_offset() * TIMESTAMP_FACTOR)
}

fn message_text(db: &Connection, message: &mut Message) -> String {
    let has_text = message
        .text
        .as_deref()
        .is_some_and(|text| !text.trim().is_empty());
    if !has_text {
        if let Ok(body) = message.parse_body(db) {
            message.apply_body(body);
        }
    }

    message
        .text
        .as_deref()
        .unwrap_or_default()
        .trim()
        .to_string()
}

fn message_id(message: &Message, fallback_index: usize) -> String {
    let guid = message.guid.trim();
    if !guid.is_empty() {
        guid.to_string()
    } else if message.rowid > 0 {
        format!("rowid-{}", message.rowid)
    } else {
        format!("row-{:06}", fallback_index + 1)
    }
}

fn is_business_sms_sender(sender: &str) -> bool {
    let trimmed = sender.trim();
    if trimmed.is_empty() {
        return false;
    }

    let lower = trimmed.to_ascii_lowercase();
    if lower == "me" || lower == "you" {
        return false;
    }

    if trimmed.starts_with('+') || trimmed.contains('@') {
        return false;
    }

    let has_ascii_letter = trimmed
        .chars()
        .any(|character| character.is_ascii_alphabetic());
    let digit_count = trimmed
        .chars()
        .filter(|character| character.is_ascii_digit())
        .count();

    has_ascii_letter || (digit_count > 0 && digit_count < 7)
}

fn write_finance_csv(
    output_path: &Path,
    layout: FinanceCsvLayout,
    messages: Vec<FinanceMessage>,
) -> Result<CsvExport, String> {
    fs::create_dir_all(output_path).map_err(to_string)?;
    let row_count = messages.len();

    match layout {
        FinanceCsvLayout::Combined => {
            let path = output_path.join(layout.output_name());
            let sender_count = messages
                .iter()
                .map(|message| &message.sender)
                .collect::<HashSet<_>>()
                .len();
            replace_when_finished(&path, |part| write_finance_csv_file(part, &messages))?;
            Ok(CsvExport {
                path,
                row_count,
                file_count: 1,
                sender_count: Some(sender_count),
            })
        }
        FinanceCsvLayout::BySender => {
            let path = output_path.join(layout.output_name());

            let mut by_sender: BTreeMap<Rc<str>, Vec<FinanceMessage>> = BTreeMap::new();
            for message in messages {
                by_sender
                    .entry(Rc::clone(&message.sender))
                    .or_default()
                    .push(message);
            }

            replace_when_finished(&path, |part| {
                fs::create_dir_all(part).map_err(to_string)?;
                let mut used_file_names = HashSet::new();
                for (index, (sender, messages)) in by_sender.iter().enumerate() {
                    let file_name =
                        unique_sender_csv_file_name(sender, &mut used_file_names, index + 1);
                    write_finance_csv_file(&part.join(file_name), messages)?;
                }
                Ok(())
            })?;

            Ok(CsvExport {
                path,
                row_count,
                file_count: by_sender.len(),
                sender_count: Some(by_sender.len()),
            })
        }
    }
}

fn write_finance_csv_file(path: &Path, messages: &[FinanceMessage]) -> Result<(), String> {
    let write = || {
        let mut csv = CsvWriter::create(path, &CSV_HEADER)?;
        for message in messages {
            csv.write_row(&[
                &message.sender,
                &message.received_at,
                &message.message_id,
                &message.message,
            ])?;
        }
        csv.finish()
    };
    write().map_err(to_string)
}

fn unique_sender_csv_file_name(
    sender: &str,
    used_file_names: &mut HashSet<String>,
    fallback_index: usize,
) -> String {
    let base = safe_sender_file_stem(sender, fallback_index);
    let mut candidate = format!("{base}.csv");
    let mut candidate_key = sender_csv_file_key(&candidate);
    let mut suffix = 2;

    while used_file_names.contains(&candidate_key) {
        candidate = format!("{base}-{suffix}.csv");
        candidate_key = sender_csv_file_key(&candidate);
        suffix += 1;
    }

    used_file_names.insert(candidate_key);
    candidate
}

fn safe_sender_file_stem(sender: &str, fallback_index: usize) -> String {
    let mut stem = String::new();
    let mut last_was_separator = false;

    for character in sender.chars() {
        if character.is_ascii_alphanumeric() {
            stem.push(character);
            last_was_separator = false;
        } else if !last_was_separator {
            stem.push('-');
            last_was_separator = true;
        }

        if stem.len() >= 80 {
            break;
        }
    }

    let stem = if stem.trim_matches('-').is_empty() {
        format!("sender-{fallback_index:03}")
    } else {
        stem.trim_matches('-').to_string()
    };

    if is_windows_reserved_file_stem(&stem) {
        format!("sender-{stem}")
    } else {
        stem
    }
}

fn sender_csv_file_key(file_name: &str) -> String {
    file_name.to_ascii_lowercase()
}

fn is_windows_reserved_file_stem(stem: &str) -> bool {
    let base = stem
        .split_once('.')
        .map(|(base, _)| base)
        .unwrap_or(stem)
        .trim_end_matches([' ', '.'])
        .to_ascii_uppercase();

    matches!(
        base.as_str(),
        "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
    ) || (base.len() == 4
        && (base.starts_with("COM") || base.starts_with("LPT"))
        && base
            .as_bytes()
            .get(3)
            .is_some_and(|digit| (b'1'..=b'9').contains(digit)))
}

/// Writes next to `path` first, and only then takes its place. When anything goes wrong, such as a
/// full disk or a file that is open in Excel, the earlier export is still there and still whole.
fn replace_when_finished(
    path: &Path,
    write: impl FnOnce(&Path) -> Result<(), String>,
) -> Result<(), String> {
    let part = sibling(path, "part");
    remove_if_present(&part)?;

    let finished = write(&part).and_then(|()| {
        if path.is_dir() || (part.is_dir() && path.exists()) {
            swap_folders(path, &part)
        } else {
            // One move that also replaces, so there is no moment without a file.
            fs::rename(&part, path).map_err(|error| describe_busy_file(path, &error))
        }
    });
    if finished.is_err() {
        let _ = remove_if_present(&part);
    }
    finished
}

/// Folders can't replace each other in one move, so the earlier one steps aside first.
fn swap_folders(path: &Path, part: &Path) -> Result<(), String> {
    let earlier = sibling(path, "old");
    remove_if_present(&earlier)?;
    fs::rename(path, &earlier).map_err(|error| describe_busy_file(path, &error))?;
    if let Err(error) = fs::rename(part, path) {
        let message = describe_busy_file(path, &error);
        return Err(match fs::rename(&earlier, path) {
            Ok(()) => message,
            Err(_) => format!("{message}. Your earlier files are in {}", earlier.display()),
        });
    }
    let _ = remove_if_present(&earlier);
    Ok(())
}

fn sibling(path: &Path, ending: &str) -> PathBuf {
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    path.with_file_name(format!(".{name}.{ending}"))
}

/// Windows refuses to move a file or folder that another program has open.
fn describe_busy_file(path: &Path, error: &std::io::Error) -> String {
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    format!("{name} is open in another program, so it could not be replaced: {error}")
}

fn remove_if_present(path: &Path) -> Result<(), String> {
    match fs::symlink_metadata(path) {
        Ok(metadata) => remove_existing_output_path(path, &metadata),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error.to_string()),
    }
}

fn remove_existing_output_path(path: &Path, metadata: &fs::Metadata) -> Result<(), String> {
    let file_type = metadata.file_type();
    if metadata.is_dir() && !file_type.is_symlink() {
        return fs::remove_dir_all(path).map_err(to_string);
    }

    if file_type.is_symlink() && path.is_dir() {
        return fs::remove_dir(path)
            .or_else(|_| fs::remove_file(path))
            .map_err(to_string);
    }

    fs::remove_file(path).map_err(to_string)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        sample_backup::write_encrypted_backup,
        support::{path_text, test_support::TempFolder},
    };
    use chrono::{Local, TimeZone, Utc};
    use imessage_database::tables::messages::models::Service;
    use std::{env, time::Instant};

    const NANOSECONDS: i64 = 1_000_000_000;

    struct TestMessage<'a> {
        rowid: i32,
        guid: &'a str,
        text: &'a str,
        service: &'a str,
        handle_id: Option<i32>,
        date: i64,
        is_from_me: bool,
    }

    impl Default for TestMessage<'_> {
        fn default() -> Self {
            Self {
                rowid: 1,
                guid: "GUID",
                text: "Card purchase",
                service: "SMS",
                handle_id: Some(1),
                date: 0,
                is_from_me: false,
            }
        }
    }

    fn empty_database() -> Connection {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch(
            "
            CREATE TABLE handle (
                ROWID INTEGER PRIMARY KEY,
                id TEXT NOT NULL,
                person_centric_id TEXT
            );
            CREATE TABLE chat_message_join (chat_id INTEGER, message_id INTEGER);
            CREATE TABLE message_attachment_join (message_id INTEGER);
            CREATE TABLE message (
                rowid INTEGER PRIMARY KEY,
                guid TEXT NOT NULL,
                text TEXT,
                service TEXT,
                handle_id INTEGER,
                destination_caller_id TEXT,
                subject TEXT,
                date INTEGER NOT NULL,
                date_read INTEGER DEFAULT 0,
                date_delivered INTEGER DEFAULT 0,
                is_from_me INTEGER NOT NULL DEFAULT 0,
                is_read INTEGER DEFAULT 0,
                item_type INTEGER DEFAULT 0,
                other_handle INTEGER,
                share_status INTEGER DEFAULT 0,
                share_direction INTEGER,
                group_title TEXT,
                group_action_type INTEGER DEFAULT 0,
                associated_message_guid TEXT,
                associated_message_type INTEGER,
                balloon_bundle_id TEXT,
                expressive_send_style_id TEXT,
                thread_originator_guid TEXT,
                thread_originator_part TEXT,
                date_edited INTEGER DEFAULT 0,
                associated_message_emoji TEXT
            );
            CREATE INDEX message_idx_handle ON message(handle_id, date);
            CREATE INDEX message_idx_thread ON message(thread_originator_guid);
            CREATE INDEX join_idx ON chat_message_join(message_id, chat_id);
            CREATE INDEX attachment_idx ON message_attachment_join(message_id);
            INSERT INTO handle (ROWID, id) VALUES
                (1, 'BANKSMS'),
                (2, '+94771234567'),
                (3, 'ALERT99'),
                (4, 'normal@example.com'),
                (5, '7788');
            ",
        )
        .unwrap();
        db
    }

    fn insert(db: &Connection, message: TestMessage) {
        db.prepare_cached(
            "INSERT INTO message (rowid, guid, text, service, handle_id, date, is_from_me)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        )
        .unwrap()
        .execute((
            message.rowid,
            message.guid,
            message.text,
            message.service,
            message.handle_id,
            message.date,
            message.is_from_me,
        ))
        .unwrap();
    }

    fn sample_database() -> Connection {
        let db = empty_database();
        let date = Utc
            .with_ymd_and_hms(2026, 5, 21, 13, 2, 3)
            .unwrap()
            .timestamp()
            - get_offset();
        for (index, (guid, service, handle_id, is_from_me)) in [
            ("SMS-GUID-10", "SMS", 1, false),
            ("PHONE-GUID-11", "SMS", 2, false),
            ("", "SMS", 3, false),
            ("IM-GUID-13", "iMessage", 1, false),
            ("ME-GUID-14", "SMS", 1, true),
            ("MAIL-GUID-15", "SMS", 4, false),
        ]
        .into_iter()
        .enumerate()
        {
            insert(
                &db,
                TestMessage {
                    rowid: 10 + index as i32,
                    guid,
                    service,
                    handle_id: Some(handle_id),
                    date: date + index as i64,
                    is_from_me,
                    ..Default::default()
                },
            );
        }
        db
    }

    fn collect(db: &Connection, filters: MessageFilters) -> Result<Vec<FinanceMessage>, String> {
        collect_finance_messages(db, &filters, &CancelFlag::default())
    }

    fn local_date(year: i32, month: u32, day: u32, hour: u32, minute: u32) -> i64 {
        let time = Local
            .with_ymd_and_hms(year, month, day, hour, minute, 0)
            .unwrap();
        (time.timestamp() - get_offset()) * NANOSECONDS
    }

    #[test]
    fn keeps_received_business_sms_with_apple_message_ids() {
        let messages = collect(&sample_database(), MessageFilters::default()).unwrap();
        let summary = messages
            .iter()
            .map(|message| (&*message.sender, message.message_id.as_str()))
            .collect::<Vec<_>>();

        assert_eq!(
            summary,
            [("BANKSMS", "SMS-GUID-10"), ("ALERT99", "rowid-12")]
        );
        assert!(messages[0].received_at.starts_with("2026-05-21T"));
    }

    #[test]
    fn both_ends_of_the_date_range_are_included() {
        let db = empty_database();
        for (rowid, guid, date) in [
            (1, "before", local_date(2026, 5, 31, 23, 59)),
            (2, "first-minute", local_date(2026, 6, 1, 0, 0)),
            (3, "last-day-morning", local_date(2026, 6, 30, 8, 15)),
            (4, "last-day-night", local_date(2026, 6, 30, 23, 59)),
            (5, "after", local_date(2026, 7, 1, 0, 0)),
        ] {
            insert(
                &db,
                TestMessage {
                    rowid,
                    guid,
                    date,
                    ..Default::default()
                },
            );
        }
        let ids = |start_date, end_date| {
            collect(
                &db,
                MessageFilters {
                    start_date,
                    end_date,
                    text: None,
                },
            )
            .unwrap()
            .into_iter()
            .map(|message| message.message_id)
            .collect::<Vec<_>>()
        };

        assert_eq!(
            ids(Some("2026-06-01"), Some("2026-06-30")),
            ["first-minute", "last-day-morning", "last-day-night"]
        );
        assert_eq!(
            ids(Some("2026-06-30"), Some("2026-06-30")),
            ["last-day-morning", "last-day-night"]
        );
        assert_eq!(ids(None, Some("2026-05-31")), ["before"]);
        assert!(collect(
            &db,
            MessageFilters {
                end_date: Some("2026-02-31"),
                ..Default::default()
            }
        )
        .is_err());
    }

    #[test]
    fn text_filter_matches_sender_or_message() {
        let db = sample_database();
        let count = |text| {
            collect(
                &db,
                MessageFilters {
                    text: Some(text),
                    ..Default::default()
                },
            )
            .map_or(0, |messages| messages.len())
        };

        assert_eq!(count("bank"), 1);
        assert_eq!(count("  PURCHASE "), 2);
        assert_eq!(count("nothing like this"), 0);
    }

    #[test]
    fn reads_databases_from_older_ios_versions() {
        let db = sample_database();
        db.execute_batch(
            "ALTER TABLE message DROP COLUMN associated_message_emoji;
             ALTER TABLE message DROP COLUMN date_edited;
             ALTER TABLE message DROP COLUMN thread_originator_part;",
        )
        .unwrap();

        assert_eq!(collect(&db, MessageFilters::default()).unwrap().len(), 2);
    }

    #[test]
    fn reads_an_in_memory_database_image() {
        let image = sample_database().serialize(MAIN_DB).unwrap().to_vec();
        let mut db = Connection::open_in_memory().unwrap();
        db.deserialize_read_exact(MAIN_DB, &image[..], image.len(), true)
            .unwrap();

        assert_eq!(collect(&db, MessageFilters::default()).unwrap().len(), 2);
    }

    #[test]
    fn an_encrypted_backup_opens_with_its_password_only() {
        let root = TempFolder::new("encrypted-backup");
        let mut image = sample_database().serialize(MAIN_DB).unwrap().to_vec();
        // The mode iPhones use, which SQLite refuses to open from memory.
        image[18..20].fill(2);
        write_encrypted_backup(&root, &image, "opensesame");
        let backup = path_text(&root);
        let export = |password| {
            export_finance_csv(
                &FinanceCsvRequest {
                    platform: Some("iOS"),
                    source_path: Some(&backup),
                    output_path: &path_text(&root.join("out")),
                    layout: FinanceCsvLayout::Combined,
                    filters: MessageFilters::default(),
                    backup_password: password,
                },
                &CancelFlag::default(),
                |_| {},
            )
        };

        assert_eq!(export(Some("opensesame")).unwrap().row_count, 2);
        assert!(export(Some("wrong"))
            .err()
            .unwrap()
            .contains("password did not work"));
        assert!(export(None).is_err());
    }

    #[test]
    fn a_failed_export_leaves_the_earlier_one_whole() {
        let root = TempFolder::new("replace");
        let file = root.join("export.csv");
        let folder = root.join("by-sender");
        fs::write(&file, "earlier").unwrap();
        fs::create_dir_all(&folder).unwrap();
        fs::write(folder.join("BANK.csv"), "earlier").unwrap();

        for path in [&file, &folder] {
            let failed = replace_when_finished(path, |part| {
                fs::write(part, "half").unwrap();
                Err("disk full".to_string())
            });
            assert_eq!(failed, Err("disk full".to_string()));
        }

        assert_eq!(fs::read_to_string(&file).unwrap(), "earlier");
        assert_eq!(
            fs::read_to_string(folder.join("BANK.csv")).unwrap(),
            "earlier"
        );
        assert_eq!(
            fs::read_dir(&*root).unwrap().count(),
            2,
            "nothing left over"
        );
    }

    #[cfg(windows)]
    #[test]
    fn a_file_open_in_another_program_is_named() {
        use std::os::windows::fs::OpenOptionsExt;
        let root = TempFolder::new("busy-file");
        let file = root.join("export.csv");
        fs::write(&file, "earlier").unwrap();
        // Excel shares reading and nothing else.
        let _open = fs::OpenOptions::new()
            .read(true)
            .share_mode(1)
            .open(&file)
            .unwrap();

        let error = replace_when_finished(&file, |part| fs::write(part, "new").map_err(to_string))
            .unwrap_err();

        assert!(
            error.contains("export.csv is open in another program"),
            "{error}"
        );
        assert_eq!(fs::read_to_string(&file).unwrap(), "earlier");
    }

    #[test]
    fn a_cancelled_export_keeps_the_earlier_file() {
        let root = TempFolder::new("cancelled");
        let database = root.join("chat.db");
        fs::write(&database, &*sample_database().serialize(MAIN_DB).unwrap()).unwrap();
        let earlier = root.join(COMBINED_FILE);
        fs::write(&earlier, "earlier").unwrap();
        let export = |stop_at: &str| {
            let cancel = CancelFlag::default();
            export_finance_csv(
                &FinanceCsvRequest {
                    platform: Some("macOS"),
                    source_path: Some(&path_text(&database)),
                    output_path: &path_text(&root),
                    layout: FinanceCsvLayout::Combined,
                    filters: MessageFilters::default(),
                    backup_password: None,
                },
                &cancel,
                |line| {
                    if line.starts_with(stop_at) {
                        cancel.cancel();
                    }
                },
            )
        };

        for stop_at in ["Reading", "Writing"] {
            assert_eq!(
                export(stop_at).err().as_deref(),
                Some(crate::runs::CANCELLED_MESSAGE)
            );
            assert_eq!(fs::read_to_string(&earlier).unwrap(), "earlier");
        }
        assert_eq!(export("never").unwrap().row_count, 2);
        assert_ne!(fs::read_to_string(&earlier).unwrap(), "earlier");
    }

    #[test]
    fn selects_the_same_messages_as_the_general_upstream_query() {
        let db = varied_database(4_000);
        let expected = upstream_reference_rows(&db);
        let actual = collect(&db, MessageFilters::default())
            .unwrap()
            .into_iter()
            .map(|row| {
                (
                    row.sender.to_string(),
                    row.received_at,
                    row.message_id,
                    row.message,
                )
            })
            .collect::<Vec<_>>();

        assert!(expected.len() > 100);
        assert_eq!(actual, expected);
    }

    #[test]
    fn writes_combined_and_per_sender_files() {
        let messages = collect(&sample_database(), MessageFilters::default()).unwrap();
        let root = TempFolder::new("finance-csv");

        let combined =
            write_finance_csv(&root, FinanceCsvLayout::Combined, messages.clone()).unwrap();
        let csv = fs::read_to_string(&combined.path).unwrap();
        assert!(csv.starts_with("sender,received_at,message_id,message\r\nBANKSMS,"));
        assert!(csv.contains(",SMS-GUID-10,Card purchase\r\n"));
        assert!(csv.contains("ALERT99,"));
        assert!(!csv.contains("+94771234567"));
        assert!(!csv.contains("normal@example.com"));
        assert_eq!((combined.row_count, combined.sender_count), (2, Some(2)));

        let stale_folder = root.join(BY_SENDER_FOLDER);
        fs::create_dir_all(&stale_folder).unwrap();
        fs::write(stale_folder.join("STALE.csv"), "stale").unwrap();

        let by_sender = write_finance_csv(&root, FinanceCsvLayout::BySender, messages).unwrap();
        let read = |name: &str| fs::read_to_string(by_sender.path.join(name)).unwrap();
        assert!(!by_sender.path.join("STALE.csv").exists());
        assert!(read("BANKSMS.csv").contains(",SMS-GUID-10,"));
        assert!(read("ALERT99.csv").contains(",rowid-12,"));
        assert_eq!((by_sender.row_count, by_sender.file_count), (2, 2));
    }

    #[test]
    fn sender_file_names_are_windows_safe() {
        let mut used = HashSet::new();
        let mut name = |sender, index| unique_sender_csv_file_name(sender, &mut used, index);

        assert_eq!(name("BANK", 1), "BANK.csv");
        assert_eq!(name("bank", 2), "bank-2.csv");
        assert_eq!(name("CON", 3), "sender-CON.csv");
        assert_eq!(name("lpt1", 4), "sender-lpt1.csv");
        assert_eq!(name("***", 5), "sender-005.csv");
    }

    #[test]
    fn unlock_errors_use_safe_password_retry_copy() {
        assert_eq!(
            describe_backup_access_error(BackupError::PasswordOrKeyIncorrect),
            "The backup password did not work, or the backup could not be unlocked. Re-enter the password and try again."
        );
        let full = "There is not enough space on the disk. (os error 112)";
        assert_eq!(
            describe_backup_access_error(BackupError::Crypto(full.to_string())),
            full
        );
        // The password is checked first, so this is a damaged backup and not a wrong password.
        assert!(
            !describe_backup_access_error(BackupError::ManifestDbNotFound).contains("password")
        );
    }

    /// Run with: cargo test --release -- --ignored --nocapture finance_query_benchmark
    #[test]
    #[ignore = "benchmark"]
    fn finance_query_benchmark() {
        let db = varied_database(300_000);

        let started = Instant::now();
        let reference = upstream_reference_rows(&db);
        let general_query = started.elapsed();
        let started = Instant::now();
        let messages = collect(&db, MessageFilters::default()).unwrap();
        let finance_query = started.elapsed();

        assert_eq!(messages.len(), reference.len());
        println!(
            "300,000 messages, {} finance rows: general query {general_query:?}, finance query {finance_query:?}",
            messages.len()
        );
    }

    #[test]
    #[ignore = "requires a local iPhone backup and writes sensitive CSV output outside the repo"]
    fn local_iphone_backup_structured_csv_smoke_export() -> Result<(), String> {
        let backup_path = env::var("CHAT_EXPORT_MATE_REAL_BACKUP_PATH")
            .map_err(|_| "Set CHAT_EXPORT_MATE_REAL_BACKUP_PATH to a local backup folder.")?;
        let output_path = env::var("CHAT_EXPORT_MATE_REAL_OUTPUT_PATH")
            .map_err(|_| "Set CHAT_EXPORT_MATE_REAL_OUTPUT_PATH to an external output folder.")?;
        let repo_root =
            env::current_dir().map_err(|_| "Could not identify the repository root.")?;
        if PathBuf::from(&output_path).starts_with(repo_root) {
            return Err("Choose an output folder outside the repository.".to_string());
        }

        let result = export_finance_csv(
            &FinanceCsvRequest {
                platform: Some("iOS"),
                source_path: Some(&backup_path),
                output_path: &output_path,
                layout: FinanceCsvLayout::Combined,
                filters: MessageFilters::default(),
                backup_password: None,
            },
            &CancelFlag::default(),
            |_| {},
        )
        .map_err(|_| "The smoke export failed for the local backup.")?;
        let size = fs::metadata(&result.path)
            .map_err(|_| "The smoke CSV output file was not created.")?
            .len();

        if result.row_count == 0 || result.file_count != 1 || size == 0 {
            return Err("The smoke export did not produce the expected combined CSV.".to_string());
        }
        Ok(())
    }

    /// Deterministic mix of senders, services, blank bodies and missing handles. Mostly personal
    /// chats, like a real phone.
    fn varied_database(message_count: i32) -> Connection {
        let db = empty_database();
        db.execute_batch("BEGIN").unwrap();
        let start = local_date(2024, 1, 1, 9, 0);
        for rowid in 1..=message_count {
            let guid = if rowid % 97 == 0 {
                String::new()
            } else {
                format!("GUID-{rowid}")
            };
            let text = if rowid % 53 == 0 {
                "  ".to_string()
            } else {
                format!("Message {rowid}, ok")
            };
            insert(
                &db,
                TestMessage {
                    rowid,
                    guid: &guid,
                    text: &text,
                    service: ["SMS", "iMessage", "RCS", "SMS", "rcs"][(rowid % 5) as usize],
                    handle_id: match rowid % 40 {
                        0 => Some(1),
                        1 => Some(3),
                        2 => Some(5),
                        3 => None,
                        4 => Some(999),
                        5 => Some(0),
                        6 => Some(4),
                        _ => Some(2),
                    },
                    date: start + i64::from(rowid) * 60 * NANOSECONDS,
                    is_from_me: rowid % 7 == 0,
                },
            );
        }
        db.execute_batch(
            "INSERT INTO chat_message_join SELECT handle_id, rowid FROM message;
             COMMIT;",
        )
        .unwrap();
        db
    }

    /// The straightforward version: decode every message on the phone, then filter.
    fn upstream_reference_rows(db: &Connection) -> Vec<(String, String, String, String)> {
        let names = Handle::cache(db).unwrap();
        let context = QueryContext::default();
        let mut statement = Message::stream_rows(db, &context).unwrap();
        let mut rows = Vec::new();
        for message in Message::rows(&mut statement, []).unwrap() {
            let mut message = message.unwrap();
            if message.is_from_me || !matches!(message.service(), Service::SMS | Service::RCS) {
                continue;
            }
            let sender = message
                .handle_id
                .and_then(|id| names.get(&id).cloned())
                .unwrap_or_else(|| "Unknown".to_string());
            if !is_business_sms_sender(&sender) {
                continue;
            }
            let text = message_text(db, &mut message);
            if text.is_empty() {
                continue;
            }
            let received_at = message
                .date(get_offset())
                .unwrap()
                .format("%Y-%m-%dT%H:%M:%S%.3f%:z")
                .to_string();
            let id = message_id(&message, rows.len());
            rows.push((sender, received_at, id, text));
        }
        rows
    }
}
