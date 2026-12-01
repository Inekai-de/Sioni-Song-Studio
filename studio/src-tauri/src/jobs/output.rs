use crate::{
    audio_export::tags,
    error::{message, Error, Result},
};
use std::path::Path;
use tokio::io::AsyncWriteExt;
use tokio_util::sync::CancellationToken;

// Stable Audio returns a plain PCM WAV. Add the RIFF INFO comment as we save it,
// without loading and rewriting the whole track a second time.
fn wav_info_tail(audio: &mut [u8], comment: &str) -> Option<Vec<u8>> {
    let header = audio.get(..44)?;
    let riff_size = u32::from_le_bytes(header[4..8].try_into().ok()?);
    let data_size = u32::from_le_bytes(header[40..44].try_into().ok()?);
    if &header[..4] != b"RIFF" || &header[8..16] != b"WAVEfmt "
        || header[16..20] != 16u32.to_le_bytes() || header[20..22] != 1u16.to_le_bytes()
        || &header[36..40] != b"data" || data_size % 2 != 0
        || u64::from(data_size) + 44 != audio.len() as u64
        || u64::from(riff_size) + 8 != audio.len() as u64
    {
        return None;
    }
    let length = u32::try_from(comment.len()).ok()?.checked_add(1)?;
    let list_size = length.checked_add(length % 2)?.checked_add(12)?;
    let tail_size = list_size.checked_add(8)?;
    let final_size = riff_size.checked_add(tail_size)?;
    let mut tail = Vec::with_capacity(tail_size as usize);
    tail.extend_from_slice(b"LIST");
    tail.extend_from_slice(&list_size.to_le_bytes());
    tail.extend_from_slice(b"INFOICMT");
    tail.extend_from_slice(&length.to_le_bytes());
    tail.extend_from_slice(comment.as_bytes());
    tail.resize(tail_size as usize, 0);
    audio[4..8].copy_from_slice(&final_size.to_le_bytes());
    Some(tail)
}

pub(super) async fn save(
    dir: &Path,
    sid: &str,
    extension: &str,
    mut bytes: Vec<u8>,
    cancel: &CancellationToken,
    provenance: Option<&str>,
) -> Result<String> {
    tokio::fs::create_dir_all(dir).await?;
    let filename = format!("{sid}.{extension}");
    let temp = dir.join(format!("{sid}.part"));
    let result = async {
        let tail = provenance.filter(|_| extension == "wav")
            .and_then(|comment| wav_info_tail(&mut bytes, comment));
        let tagged = tail.is_some();
        {
            let mut file = tokio::fs::File::create(&temp).await?;
            file.write_all(&bytes).await?;
            if let Some(tail) = tail { file.write_all(&tail).await?; }
            file.flush().await?;
        }
        drop(bytes);
        if cancel.is_cancelled() {
            return Err(Error::Cancelled);
        }
        if let Some(provenance) = provenance.filter(|_| !tagged && tags::supports(extension)) {
            let (temp, extension, provenance) =
                (temp.clone(), extension.to_owned(), provenance.to_owned());
            tokio::task::spawn_blocking(move || tags::write(&temp, &extension, &provenance))
                .await
                .map_err(|error| message(error.to_string()))??;
        }
        if cancel.is_cancelled() {
            return Err(Error::Cancelled);
        }
        tokio::fs::rename(&temp, dir.join(&filename)).await?;
        Ok(filename)
    }
    .await;
    if result.is_err() {
        let _ = tokio::fs::remove_file(temp).await;
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{audio_provenance, catalog::Selection};
    use serde_json::json;

    #[tokio::test]
    async fn saved_audio_carries_the_song_provenance_in_a_wav_info_chunk() {
        let dir = tempfile::tempdir().unwrap();
        let pcm = b"RIFF\x26\0\0\0WAVEfmt \x10\0\0\0\x01\0\x01\0\x40\x1f\0\0\x80\x3e\0\0\x02\0\x10\0data\x02\0\0\0\x01\0";
        let mut metadata = json!({});
        audio_provenance::capture(
            &mut metadata,
            &Selection {
                provider: "mulacover".into(),
                synthesis: "mulacover-noncommercial".into(),
                language: String::new(),
            },
            &json!({"reference_audio": "fixture"}),
        );
        let comment = audio_provenance::comment(&metadata).unwrap();
        let saved = save(
            dir.path(),
            "song",
            "wav",
            pcm.to_vec(),
            &CancellationToken::new(),
            Some(&comment),
        )
        .await
        .unwrap();

        let copy = dir.path().join("copied.wav");
        std::fs::copy(dir.path().join(saved), &copy).unwrap();
        let bytes = std::fs::read(copy).unwrap();
        let info = bytes
            .windows(8)
            .position(|window| window == b"INFOICMT")
            .unwrap();
        let size = u32::from_le_bytes(bytes[info + 8..info + 12].try_into().unwrap()) as usize;
        let embedded = std::str::from_utf8(&bytes[info + 12..info + 11 + size]).unwrap();
        assert!(embedded.contains("Music model: MuLaCover"));
        assert!(embedded.contains("Commercial use requires written permission from MuLa Labs."));
        assert!(embedded.contains("Source: https://huggingface.co/HeartMuLa/MuLaCover/blob/0f5ca612a41134738a14a28f95ed80bfa9b52adc/MODEL_LICENSE"));
        assert!(embedded.contains("Reference audio: Check rights to the recording"));
        assert!(bytes.windows(10).any(|chunk| chunk == &pcm[36..]));
    }
}
