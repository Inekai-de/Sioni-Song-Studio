const collections = [
  [
    "orbit",
    /space|sci.?fi|kosm|cosm|satellit|futur|ambient|drone|synth|black knight|ele[ck]tron/i,
    ["#121635", "#594184", "#f6aa82"],
  ],
  [
    "ridge",
    /epic|episch|cinema|orches|klass|classi|score|trailer|folk|country|akust|acoustic/i,
    ["#132d39", "#407478", "#f4cc93"],
  ],
  [
    "stage",
    /rock|metal|punk|grunge|guitar|gitarre|blues/i,
    ["#231e35", "#823f56", "#ffd88d"],
  ],
  [
    "neon",
    /pop|dance|disco|house|techno|club|hop|trap|rap/i,
    ["#192744", "#784575", "#ffb298"],
  ],
  [
    "arch",
    /gregor|choral|sacred|kloster|chant|kirch/i,
    ["#202945", "#68627c", "#eccb86"],
  ],
  [
    "tide",
    /jazz|piano|klavier|soul|chill|lo.?fi|smooth|ballad/i,
    ["#152c36", "#3a6970", "#f2cdb0"],
  ],
];
function hash(text) {
  let n = 2166136261;
  for (const c of text) n = Math.imul(n ^ c.charCodeAt(0), 16777619);
  return n >>> 0;
}
const recent = new Map();
export function pattern(song, category) {
  const keyword =
    category +
    " " +
    (song.title || "") +
    " " +
    (song.params?.style || "") +
    " " +
    (song.caption || "") +
    " " +
    (song.params?.prompt || "");
  const seed = hash(song.id),
    [motif, , colors] =
      collections.find(([, test]) => test.test(category)) ||
      collections.find(([, test]) => test.test(keyword)) ||
      collections[seed % collections.length];
  const key = motif + ":" + seed;
  if (recent.has(key)) return recent.get(key);
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d");
  if (!g) return "";
  let state = seed;
  const random = () =>
    (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
  const ramp = g.createLinearGradient(0, 0, 190, 256);
  ramp.addColorStop(0, colors[0]);
  ramp.addColorStop(0.7, colors[1]);
  ramp.addColorStop(1, colors[0]);
  g.fillStyle = ramp;
  g.fillRect(0, 0, 256, 256);
  const dot = (x, y, r, fill) => {
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fillStyle = fill;
    g.fill();
  };
  const cx = 97 + random() * 64,
    cy = 88 + random() * 31;
  if (motif === "orbit") {
    for (let i = 0; i < 100; i++)
      dot(
        random() * 256,
        random() * 250,
        0.4 + random(),
        i % 6 === 0 ? colors[2] : "#e6def0",
      );
    g.save();
    g.translate(cx, cy + 18);
    g.rotate(-0.43);
    g.strokeStyle = colors[2];
    g.lineWidth = 2;
    g.beginPath();
    g.ellipse(0, 0, 88, 17, 0, Math.PI, 2 * Math.PI);
    g.stroke();
    const planet = g.createLinearGradient(-24, -35, 31, 34);
    planet.addColorStop(0, colors[2]);
    planet.addColorStop(0.48, colors[1]);
    planet.addColorStop(1, colors[0]);
    dot(0, 0, 42, planet);
    g.beginPath();
    g.ellipse(0, 0, 88, 17, 0, 0, Math.PI);
    g.stroke();
    g.restore();
  } else if (motif === "ridge" || motif === "stage") {
    dot(cx, cy, 30 + random() * 12, colors[2]);
    for (let layer = 0; layer < 4; layer++) {
      const pts = [];
      for (let x = -32; x < 300; x += 28)
        pts.push([
          x,
          105 + layer * 26 - random() * (motif === "stage" ? 74 : 42),
        ]);
      g.beginPath();
      g.moveTo(-32, 256);
      for (const [x, y] of pts) g.lineTo(x, y);
      g.lineTo(300, 256);
      g.closePath();
      g.fillStyle = [colors[1], colors[0], colors[1], colors[0]][layer];
      g.fill();
      g.beginPath();
      for (let i = 0; i < pts.length; i++)
        i ? g.lineTo(...pts[i]) : g.moveTo(...pts[i]);
      g.strokeStyle = colors[2];
      g.globalAlpha = 0.35;
      g.stroke();
      g.globalAlpha = 1;
    }
  } else if (motif === "neon") {
    dot(cx, cy, 49, colors[2]);
    g.fillStyle = colors[1];
    for (let i = 0; i < 7; i++)
      g.fillRect(cx - 50, cy + i * 7, 100, 1 + i * 0.7);
    for (let x = 0; x < 256; ) {
      const w = 7 + random() * 16,
        y = 134 - random() * 40;
      g.fillStyle = colors[0];
      g.fillRect(x, y, w, 256 - y);
      g.fillStyle = colors[2];
      for (let j = y + 5; j < 164; j += 7)
        if (random() > 0.42) g.fillRect(x + 3, j, 2, 2);
      x += w + 1;
    }
    g.strokeStyle = colors[1];
    for (let i = -5; i < 7; i++) {
      g.beginPath();
      g.moveTo(128 + i * 10, 163);
      g.lineTo(128 + i * 72, 256);
      g.stroke();
    }
    for (let y of [168, 177, 192, 218, 250]) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(256, y);
      g.stroke();
    }
  } else if (motif === "arch") {
    for (let i = 0; i < 5; i++) {
      g.strokeStyle = i % 2 ? colors[2] : colors[1];
      g.lineWidth = i % 2 ? 2 : 6;
      g.beginPath();
      const x = 28 + i * 13;
      g.moveTo(x, 234);
      g.lineTo(x, 135);
      g.quadraticCurveTo(x, 94, 128, 26 + i * 13);
      g.quadraticCurveTo(256 - x, 94, 256 - x, 135);
      g.lineTo(256 - x, 234);
      g.stroke();
    }
    dot(128, 130, 16, colors[2]);
  } else {
    dot(cx, cy, 33, colors[2]);
    for (let i = 0; i < 16; i++) {
      g.beginPath();
      for (let x = 0; x <= 258; x += 2) {
        const y =
          117 +
          i * 6 +
          Math.sin(x * 0.022 + i * 0.31) * 12 +
          Math.sin(x * 0.009 + i) * 7;
        x ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.strokeStyle = i % 3 ? colors[1] : colors[2];
      g.lineWidth = i % 3 ? 2 : 1.4;
      g.stroke();
    }
  }
  const value = c.toDataURL("image/webp", 0.84);
  recent.set(key, value);
  if (recent.size > 96) recent.delete(recent.keys().next().value);
  return value;
}
export function localCover(song) {
  if (song.cover_url) return song.cover_url;
  const api = window.__TAURI_INTERNALS__;
  if (!api?.convertFileSrc) return "";
  if (song.cover_path) return api.convertFileSrc(song.cover_path);
  const path = song.path;
  if (
    !path ||
    !song.result_meta?.cover_art ||
    !/^[a-zA-Z0-9_-]+$/.test(song.id)
  )
    return "";
  return api.convertFileSrc(
    path.replace(/[^\\/]+$/, "") + song.id + ".cover.png",
  );
}
export function recordTools(React) {
  function Artwork({ song, custom, library, mini = false, preview = false }) {
    const ref = React.useRef(null),
      [visible, setVisible] = React.useState(!mini),
      [failed, setFailed] = React.useState("");
    React.useEffect(() => {
      if (visible || !ref.current) return;
      if (!window.IntersectionObserver) {
        setVisible(true);
        return;
      }
      const obs = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            setVisible(true);
            obs.disconnect();
          }
        },
        { rootMargin: "80px" },
      );
      obs.observe(ref.current);
      return () => obs.disconnect();
    }, [visible]);
    const category = library.byId.get(library.bySong.get(song.id))?.name || "";
    const source = custom || localCover(song);
    const fallback = React.useMemo(
      () =>
        visible && (!source || source === failed)
          ? pattern(song, category)
          : "",
      [
        visible,
        source,
        failed,
        category,
        song.id,
        song.title,
        song.caption,
        song.params?.style,
      ],
    );
    const url = visible && ((source !== failed && source) || fallback);
    return (
      <span
        ref={ref}
        className={
          preview ? "sioni-cover-preview" : mini
            ? "track-cover sioni-mini-art"
            : "record-label sioni-record-label"
        }
        data-song-art={song.id}
      >
        {url && (
          <img
            src={url}
            alt=""
            draggable="false"
            decoding="async"
            onError={() => {
              if (source) setFailed(source);
            }}
          />
        )}
      </span>
    );
  }
  return { Artwork };
}
