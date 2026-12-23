//! Builds an encrypted iPhone backup from invented data, so the password path can be tested
//! without anyone's real messages. The layout follows what crabapple reads.

use aes_kw::{KeyInit, KwAes256};
use crabapple::backup::{
    crypto::{aes_encrypt_cbc_with_padding, derive_key_from_password},
    models::keyring::EncryptionKey,
};
use imessage_database::tables::table::DEFAULT_PATH_IOS;
use plist::{Dictionary, Uid, Value};
use rusqlite::{Connection, MAIN_DB};
use std::{fs, path::Path};

const CONTACTS_PATH_IOS: &str = "31/31bb7ba8914766d4ba40d6dfb6113c8b614be442";
const PROTECTION_CLASS: u32 = 3;
const CLASS_KEY: [u8; 32] = [7; 32];
/// Real backups use millions of rounds to slow down guessing.
const ROUNDS: u32 = 10;

pub fn write_encrypted_backup(folder: &Path, messages_database: &[u8], password: &str) {
    // imessage-exporter refuses an encrypted backup that has no contacts.
    let contacts = Connection::open_in_memory().unwrap();
    contacts
        .execute_batch("CREATE TABLE ABPerson (ROWID INTEGER PRIMARY KEY)")
        .unwrap();
    let contacts = contacts.serialize(MAIN_DB).unwrap();

    let file_list = Connection::open_in_memory().unwrap();
    file_list
        .execute_batch("CREATE TABLE Files (fileID TEXT PRIMARY KEY, domain TEXT, relativePath TEXT, flags INTEGER, file BLOB)")
        .unwrap();
    for (location, original, content) in [
        (DEFAULT_PATH_IOS, "Library/SMS/sms.db", messages_database),
        (
            CONTACTS_PATH_IOS,
            "Library/AddressBook/AddressBook.sqlitedb",
            &contacts[..],
        ),
    ] {
        let (directory, file_id) = location.split_at(3);
        let key = [9; 32];
        fs::create_dir_all(folder.join(directory)).unwrap();
        fs::write(folder.join(location), encrypt(content, key)).unwrap();
        file_list
            .execute(
                "INSERT INTO Files VALUES (?, 'HomeDomain', ?, 1, ?)",
                (file_id, original, file_record(content.len(), key)),
            )
            .unwrap();
    }
    let list_key = [5; 32];
    fs::write(
        folder.join("Manifest.db"),
        encrypt(&file_list.serialize(MAIN_DB).unwrap(), list_key),
    )
    .unwrap();

    let lockdown = dictionary([
        ("DeviceName", "Sam's iPhone".into()),
        ("ProductVersion", "26.1".into()),
        ("ProductType", "iPhone15,2".into()),
        ("BuildVersion", "23B1".into()),
        ("SerialNumber", "INVENTED".into()),
        ("UniqueDeviceID", "00008110-0011223344556677".into()),
    ]);
    let manifest = dictionary([
        ("IsEncrypted", true.into()),
        ("BackupKeyBag", Value::Data(key_bag(password))),
        ("ManifestKey", Value::Data(wrapped_file_key(list_key))),
        ("Lockdown", lockdown),
        ("Applications", dictionary([])),
        ("Version", "10.0".into()),
    ]);
    manifest
        .to_file_binary(folder.join("Manifest.plist"))
        .unwrap();
    for name in ["Info.plist", "Status.plist"] {
        dictionary([("Device Name", "Sam's iPhone".into())])
            .to_file_binary(folder.join(name))
            .unwrap();
    }
}

fn key_bag(password: &str) -> Vec<u8> {
    let (first_salt, salt) = (b"first invented salt", b"second invented salt");
    let master = derive_key_from_password(password.as_bytes(), first_salt, ROUNDS, salt, ROUNDS)
        .unwrap()
        .to_vec();

    let mut bag = Vec::new();
    let mut add = |name: &[u8; 4], value: &[u8]| {
        bag.extend(name);
        bag.extend((value.len() as u32).to_be_bytes());
        bag.extend(value);
    };
    add(b"TYPE", &1_u32.to_be_bytes());
    add(b"UUID", &[1; 16]);
    add(b"WRAP", &1_u32.to_be_bytes());
    add(b"SALT", salt);
    add(b"ITER", &ROUNDS.to_be_bytes());
    add(b"DPIC", &ROUNDS.to_be_bytes());
    add(b"DPSL", first_salt);
    add(b"UUID", &[2; 16]);
    add(b"CLAS", &PROTECTION_CLASS.to_be_bytes());
    add(b"WRAP", &2_u32.to_be_bytes());
    add(b"WPKY", &wrap(CLASS_KEY, &master));
    bag
}

/// The way iPhones store details about one file: an archived object with a wrapped key.
fn file_record(size: usize, key: [u8; 32]) -> Vec<u8> {
    let number = |value: u64| Value::Integer(value.into());
    let record = dictionary([
        ("LastModified", number(0)),
        ("Flags", number(0)),
        ("GroupID", number(501)),
        ("LastStatusChange", number(0)),
        ("Birth", number(0)),
        ("Size", number(size as u64)),
        ("Mode", number(33188)),
        ("UserID", number(501)),
        ("InodeNumber", number(1)),
        ("ProtectionClass", number(PROTECTION_CLASS.into())),
        ("EncryptionKey", Value::Uid(Uid::new(2))),
    ]);
    let archive = dictionary([
        ("$top", dictionary([("root", Value::Uid(Uid::new(1)))])),
        (
            "$objects",
            Value::Array(vec![
                "$null".into(),
                record,
                dictionary([("NS.data", Value::Data(wrapped_file_key(key)))]),
            ]),
        ),
    ]);
    let mut bytes = Vec::new();
    archive.to_writer_binary(&mut bytes).unwrap();
    bytes
}

fn wrapped_file_key(key: [u8; 32]) -> Vec<u8> {
    let mut wrapped = PROTECTION_CLASS.to_le_bytes().to_vec();
    wrapped.extend(wrap(key, &CLASS_KEY));
    wrapped
}

fn wrap(key: [u8; 32], with: &[u8]) -> Vec<u8> {
    let mut wrapped = [0; 40];
    KwAes256::new(with.try_into().unwrap())
        .wrap_key(&key, &mut wrapped)
        .unwrap();
    wrapped.to_vec()
}

fn encrypt(data: &[u8], key: [u8; 32]) -> Vec<u8> {
    aes_encrypt_cbc_with_padding(data, &EncryptionKey::from(key.to_vec())).unwrap()
}

fn dictionary<const N: usize>(entries: [(&str, Value); N]) -> Value {
    Value::Dictionary(Dictionary::from_iter(
        entries.map(|(key, value)| (key.to_string(), value)),
    ))
}

/// Encrypts an invented Messages database, to try the whole app against. Run with
/// CHAT_EXPORT_MATE_SAMPLE_DB and CHAT_EXPORT_MATE_SAMPLE_BACKUP set; the password is `opensesame`.
#[test]
#[ignore = "writes a sample backup for trying the app"]
fn write_sample_backup() {
    let path = |name| std::env::var(name).unwrap_or_else(|_| panic!("set {name}"));
    let database = fs::read(path("CHAT_EXPORT_MATE_SAMPLE_DB")).unwrap();
    write_encrypted_backup(
        Path::new(&path("CHAT_EXPORT_MATE_SAMPLE_BACKUP")),
        &database,
        "opensesame",
    );
}
