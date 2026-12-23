//! CSV writing shared by the app-owned export layouts, plus the transcript-lines layout.

use crate::support::{has_extension, to_string};
use std::{
    borrow::Cow,
    fs::{self, File},
    io::{self, BufRead, BufReader, BufWriter, Write},
    path::{Path, PathBuf},
};

const TRANSCRIPT_LINES_FILE: &str = "chatexportmate-transcript-lines.csv";

/// Excel only reads UTF-8 correctly (emoji, accents, non-Latin text) when a file starts with this.
const UTF8_BOM: &[u8] = b"\xEF\xBB\xBF";

pub struct CsvExport {
    pub path: PathBuf,
    pub row_count: usize,
    pub file_count: usize,
    pub sender_count: Option<usize>,
}

/// Streams rows to disk instead of building the whole file in memory first.
pub struct CsvWriter {
    writer: BufWriter<File>,
}

impl CsvWriter {
    pub fn create(path: &Path, header: &[&str]) -> io::Result<Self> {
        let mut csv = Self {
            writer: BufWriter::new(File::create(path)?),
        };
        csv.write_row(header)?;
        Ok(csv)
    }

    /// For files people open directly in Excel. Not for files another program imports, where
    /// the marker could end up inside the first column name.
    pub fn create_for_excel(path: &Path, header: &[&str]) -> io::Result<Self> {
        let mut csv = Self {
            writer: BufWriter::new(File::create(path)?),
        };
        csv.writer.write_all(UTF8_BOM)?;
        csv.write_row(header)?;
        Ok(csv)
    }

    pub fn write_row(&mut self, fields: &[&str]) -> io::Result<()> {
        for (index, field) in fields.iter().enumerate() {
            if index > 0 {
                self.writer.write_all(b",")?;
            }
            self.writer.write_all(escape(field).as_bytes())?;
        }
        self.writer.write_all(b"\r\n")
    }

    pub fn finish(mut self) -> io::Result<()> {
        self.writer.flush()
    }
}

fn escape(value: &str) -> Cow<'_, str> {
    if value.contains([',', '"', '\n', '\r']) {
        Cow::Owned(format!("\"{}\"", value.replace('"', "\"\"")))
    } else {
        Cow::Borrowed(value)
    }
}

/// Turns the exporter's text transcripts into one CSV with a row per transcript line.
pub fn write_transcript_lines_csv(output_path: &Path) -> Result<CsvExport, String> {
    if !output_path.exists() {
        return Err("The export folder was not created.".to_string());
    }

    let text_files = transcripts_in(output_path)?;
    if text_files.is_empty() {
        return Err("No text transcript files were found in the export folder.".to_string());
    }

    let path = output_path.join(TRANSCRIPT_LINES_FILE);
    let mut csv = CsvWriter::create_for_excel(&path, &["transcript_file", "line_number", "text"])
        .map_err(to_string)?;
    let mut row_count = 0;

    for text_path in text_files {
        let transcript_name = text_path
            .strip_prefix(output_path)
            .unwrap_or(&text_path)
            .to_string_lossy()
            .replace('\\', "/");
        let transcript = BufReader::new(File::open(&text_path).map_err(to_string)?);

        for (index, line) in transcript.lines().enumerate() {
            let line = line.map_err(to_string)?;
            let text = line.trim();
            if text.is_empty() {
                continue;
            }

            csv.write_row(&[&transcript_name, &(index + 1).to_string(), text])
                .map_err(to_string)?;
            row_count += 1;
        }
    }

    csv.finish().map_err(to_string)?;
    Ok(CsvExport {
        path,
        row_count,
        file_count: 1,
        sender_count: None,
    })
}

/// The exporter puts every transcript directly in the export folder. Text files further down are
/// attachments or earlier exports, which don't belong in this one.
fn transcripts_in(folder: &Path) -> Result<Vec<PathBuf>, String> {
    let mut files = fs::read_dir(folder)
        .map_err(to_string)?
        .filter_map(Result::ok)
        .map(|entry| entry.path())
        .filter(|path| has_extension(path, "txt") && path.is_file())
        .collect::<Vec<_>>();
    files.sort();
    Ok(files)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::support::test_support::TempFolder;

    #[test]
    fn transcript_lines_csv_has_one_row_per_non_empty_line() {
        let root = TempFolder::new("transcript-csv");
        let older = root.join("2026-11-01");
        fs::create_dir_all(&older).unwrap();
        fs::write(older.join("thread.txt"), "from an earlier export").unwrap();
        fs::write(
            root.join("thread.txt"),
            "hello 👋\n\ncomma, value\nquote \"value\"\n",
        )
        .unwrap();

        let result = write_transcript_lines_csv(&root).unwrap();
        let csv = fs::read_to_string(result.path).unwrap();

        assert_eq!(
            csv,
            "\u{feff}transcript_file,line_number,text\r\n\
             thread.txt,1,hello 👋\r\n\
             thread.txt,3,\"comma, value\"\r\n\
             thread.txt,4,\"quote \"\"value\"\"\"\r\n"
        );
        assert_eq!(result.row_count, 3);
        assert_eq!(result.file_count, 1);
    }

    #[test]
    fn transcript_lines_csv_explains_missing_transcripts() {
        let root = TempFolder::new("transcript-csv-empty");

        assert!(write_transcript_lines_csv(&root).is_err());
        assert!(write_transcript_lines_csv(&root.join("missing")).is_err());
    }
}
