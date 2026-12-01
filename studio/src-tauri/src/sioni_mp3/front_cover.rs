use lofty::{
    config::{ParseOptions, WriteOptions},
    file::AudioFile,
    mpeg::MpegFile,
    picture::{Picture, PictureType},
    tag::{Accessor, TagExt},
};
use std::{
    fs::OpenOptions,
    io::{Cursor, Seek},
    path::Path,
};

/// Only the exported copy is opened for writing. Keep the existing ID3 frames and back cover.
pub(crate) fn write(path: &Path, title: &str, image: Option<&[u8]>) -> lofty::error::Result<()> {
    let mut file = OpenOptions::new().read(true).write(true).open(path)?;
    let mp3 = MpegFile::read_from(&mut file, ParseOptions::new().read_properties(false))?;
    let mut tag = mp3.id3v2().cloned().unwrap_or_default();
    if let Some(data) = image {
        let mut picture = Picture::from_reader(&mut Cursor::new(data))?;
        picture.set_pic_type(PictureType::CoverFront);
        // ID3v2.3 requires a terminated UTF-16 description. Some players reject an empty byte here.
        picture.set_description(Some("Front cover".to_owned()));
        tag.remove_picture_type(PictureType::CoverFront);
        tag.insert_picture(picture);
    }
    if !title.trim().is_empty() {
        tag.set_title(title.to_owned());
    }
    file.rewind()?;
    tag.save_to(&mut file, WriteOptions::default().use_id3v23(true))
}
