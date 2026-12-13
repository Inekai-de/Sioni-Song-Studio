use super::*;
#[test]
fn native_invocation_uses_vulkan_and_requested_length() {
    let options:Options=serde_json::from_value(json!({"caption":"Lübeck","lyrics":"Sonnenstrahlen","instrumental":false,"language":"de","steps":15,"seconds":237,"score":true,"seed":0})).unwrap();
    let mut command = Command::new("SioniAceFlash.exe");
    configure(
        &mut command,
        Path::new("D:/Eigene Musik/Größe.gguf"),
        &options,
    );
    let args = command
        .get_args()
        .map(|s| s.to_str().unwrap())
        .collect::<Vec<_>>();
    assert!(args.windows(2).any(|s| s == ["--backend", "vulkan"]));
    for key in [
        "duration_sec=237",
        "language=de",
        "generate_score=true",
        "decoder_tile_frames=64",
        "pcm24",
        "streaming",
        "D:/Eigene Musik/Größe.gguf",
    ] {
        assert!(args.contains(&key))
    }
    for key in ["cpu", "Lübeck", "Sonnenstrahlen", "python"] {
        assert!(!args.contains(&key))
    }
}
#[test]
fn preview_wav_is_bounded() {
    let d = tempfile::tempdir().unwrap();
    let raw = d.path().join("preview.raw");
    fs::write(&raw, [1, 2, 3]).unwrap();
    assert!(preview(d.path()).is_err());
    let frames: Vec<u8> = [0.1f32, 0.2, 0.3, -1.7]
        .into_iter()
        .flat_map(|x| x.to_le_bytes())
        .collect();
    fs::write(&raw, &frames).unwrap();
    let p = preview(d.path()).unwrap();
    let w = hound::WavReader::open(p).unwrap();
    assert_eq!(w.spec().sample_rate, 48000);
    assert_eq!(w.spec().channels, 2);
    assert_eq!(w.duration(), 2);
}
