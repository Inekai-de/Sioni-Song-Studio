//! Import the exact pinned files of a downloaded model without touching its source folder.
use super::Asset;
use crate::{
    download::{self, DownloadProgress},
    error::{message, Error, Result},
    verification::ModelVerifier,
};
use std::path::{Component, Path};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio_util::sync::CancellationToken;

pub(crate) async fn import(
    assets: &[Asset], source: &Path, destination: &Path, state: &Path,
    cancel: &CancellationToken, progress: impl Fn(DownloadProgress),
) -> Result<()> {
    if !source.is_absolute() || !source.is_dir() || assets.is_empty() {
        return Err(message("model_import_folder"));
    }
    tokio::fs::create_dir_all(destination).await?;
    let mut verifier = ModelVerifier::open(state);
    let mut missing = Vec::new();
    let mut needed = 0u64;
    for asset in assets {
        if cancel.is_cancelled() { return Err(Error::Cancelled); }
        let relative = Path::new(&asset.file);
        if !relative.components().all(|c| matches!(c, Component::Normal(_))) {
            return Err(message("model_import_folder"));
        }
        let target = destination.join(relative);
        if target.is_file() {
            download::verify_model(&target, &asset.download(), &mut verifier, cancel, &progress).await?;
            continue;
        }
        // Accept a model snapshot (flat), the library's model folder, or an exported package.
        let mut candidates = vec![source.join(relative)];
        if let Some(pin) = &asset.source {
            let path = Path::new(&pin.path);
            if path.components().all(|c| matches!(c, Component::Normal(_))) {
                candidates.push(source.join(path));
            }
        }
        let input = candidates.into_iter().find(|p| p.is_file())
            .ok_or_else(|| message(format!("model_import_missing|{}", asset.file)))?;
        if input.metadata()?.len() != asset.estimated_bytes {
            return Err(message(format!("model_import_size|{}", asset.file)));
        }
        needed = needed.saturating_add(asset.estimated_bytes);
        missing.push((asset, input, target));
    }
    if missing.is_empty() { return Ok(()); }
    download::ensure_space(destination, needed.saturating_add(32 * 1024 * 1024))?;
    let staging = tempfile::Builder::new().prefix(".sioni-import-").tempdir_in(destination)?;
    let mut transferred = 0u64;
    let mut buffer = vec![0u8; 1024 * 1024];
    for (asset, input, _) in &missing {
        let staged = staging.path().join(&asset.file);
        tokio::fs::create_dir_all(staged.parent().ok_or_else(|| message("model_import_folder"))?).await?;
        let mut reader = tokio::fs::File::open(input).await?;
        let mut writer = tokio::fs::File::create(&staged).await?;
        loop {
            let n = tokio::select! {
                biased;
                _=cancel.cancelled()=>return Err(Error::Cancelled),
                n=reader.read(&mut buffer)=>n?,
            };
            if n==0 { break; }
            writer.write_all(&buffer[..n]).await?;
            transferred += n as u64;
            progress(DownloadProgress {file:asset.file.clone(),phase:"copy",downloaded:transferred,total:needed,bytes_per_second:0});
        }
        writer.flush().await?;
        writer.sync_all().await?;
        drop(writer);
        download::verify_model(&staged, &asset.download(), &mut verifier, cancel, &progress).await?;
    }
    if cancel.is_cancelled() { return Err(Error::Cancelled); }
    // All checks passed. Interrupted publication can safely resume from verified destination files.
    for (asset, _, target) in missing {
        tokio::fs::create_dir_all(target.parent().ok_or_else(|| message("model_import_folder"))?).await?;
        verifier.promote(&staging.path().join(&asset.file), &target)?;
    }
    Ok(())
}
