//! Tracks runs that are in progress so the UI can stop them.

use std::{
    collections::HashMap,
    io::{self, Read},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex, MutexGuard, PoisonError,
    },
    thread,
    time::{Duration, Instant},
};

pub const CANCELLED_MESSAGE: &str = "The export was stopped before it finished.";

/// Shared "please stop" flag for one run. Workers poll it; nothing is interrupted by force.
#[derive(Clone, Default)]
pub struct CancelFlag(Arc<AtomicBool>);

impl CancelFlag {
    pub fn cancel(&self) {
        self.0.store(true, Ordering::Relaxed);
    }

    pub fn is_cancelled(&self) -> bool {
        self.0.load(Ordering::Relaxed)
    }

    pub fn check(&self) -> Result<(), String> {
        if self.is_cancelled() {
            Err(CANCELLED_MESSAGE.to_string())
        } else {
            Ok(())
        }
    }

    /// Makes a long read (such as decrypting a backup) stop at the next chunk.
    pub fn guard_reader<R: Read>(&self, reader: R) -> CancellableReader<R> {
        CancellableReader {
            reader,
            flag: self.clone(),
        }
    }
}

pub struct CancellableReader<R> {
    reader: R,
    flag: CancelFlag,
}

impl<R: Read> Read for CancellableReader<R> {
    fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
        self.flag.check().map_err(io::Error::other)?;
        self.reader.read(buffer)
    }
}

/// Runs in progress, keyed by the event id the UI chose for them.
#[derive(Clone, Default)]
pub struct ActiveRuns(Arc<Mutex<HashMap<String, CancelFlag>>>);

impl ActiveRuns {
    /// Registers a run until the returned guard is dropped.
    pub fn start(&self, event_id: &str) -> ActiveRun {
        let flag = CancelFlag::default();
        self.lock().insert(event_id.to_string(), flag.clone());
        ActiveRun {
            runs: self.clone(),
            event_id: event_id.to_string(),
            flag,
        }
    }

    /// Returns false when the run already finished.
    pub fn cancel(&self, event_id: &str) -> bool {
        match self.lock().get(event_id) {
            Some(flag) => {
                flag.cancel();
                true
            }
            None => false,
        }
    }

    pub fn is_empty(&self) -> bool {
        self.lock().is_empty()
    }

    /// Stops everything and gives workers a moment to clean up, so quitting the app does not
    /// leave an exporter process running in the background.
    pub fn cancel_all_and_wait(&self, limit: Duration) {
        for flag in self.lock().values() {
            flag.cancel();
        }

        let deadline = Instant::now() + limit;
        while !self.is_empty() && Instant::now() < deadline {
            thread::sleep(Duration::from_millis(20));
        }
    }

    fn lock(&self) -> MutexGuard<'_, HashMap<String, CancelFlag>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

pub struct ActiveRun {
    runs: ActiveRuns,
    event_id: String,
    pub flag: CancelFlag,
}

impl Drop for ActiveRun {
    fn drop(&mut self) {
        self.runs.lock().remove(&self.event_id);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_run_can_be_cancelled_only_while_it_is_active() {
        let runs = ActiveRuns::default();
        let run = runs.start("export-1");

        assert!(!run.flag.is_cancelled());
        assert!(runs.cancel("export-1"));
        assert!(run.flag.is_cancelled());

        drop(run);
        assert!(runs.is_empty());
        assert!(!runs.cancel("export-1"));
    }

    #[test]
    fn a_guarded_reader_stops_after_cancellation() {
        let flag = CancelFlag::default();
        let mut reader = flag.guard_reader(&b"decrypted database"[..]);
        let mut buffer = [0; 4];

        assert_eq!(reader.read(&mut buffer).unwrap(), 4);
        flag.cancel();
        assert_eq!(
            reader.read(&mut buffer).unwrap_err().to_string(),
            CANCELLED_MESSAGE
        );
    }
}
