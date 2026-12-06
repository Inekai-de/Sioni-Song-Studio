use crate::worker::{report, Progress};
use serde_json::json;
use std::io::{BufRead, BufReader, Read};
use std::time::{SystemTime, UNIX_EPOCH};

pub(crate) fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

pub(crate) fn read_pipe(pipe: impl Read, progress: &Progress) {
    for line in BufReader::new(pipe).lines().map_while(Result::ok) {
        if let Some(raw) = line.strip_prefix("out_time_us=") {
            if let Ok(microseconds) = raw.parse::<u64>() {
                report(
                    progress,
                    json!({"stage":"decode","units_done":microseconds/1000,"units_total":0}),
                );
            }
            continue;
        }
        let Some(raw) = line.strip_prefix("SIONI_PROGRESS ") else {
            continue;
        };
        let mut fields = raw.split_ascii_whitespace();
        let (Some(stage), Some(done), Some(total)) = (fields.next(), fields.next(), fields.next())
        else {
            continue;
        };
        let (Ok(done), Ok(total)) = (done.parse::<u64>(), total.parse::<u64>()) else {
            continue;
        };
        if fields.next().is_some() || (total > 0 && done > total) {
            continue;
        }
        if matches!(
            stage,
            "encoder_load"
                | "encode"
                | "tokenize"
                | "lm_load"
                | "listen"
                | "describe"
                | "analysis_save"
                | "context"
                | "learn"
                | "profile_save"
        ) {
            report(
                progress,
                json!({"stage":stage,"units_done":done,"units_total":total}),
            );
        }
    }
}
