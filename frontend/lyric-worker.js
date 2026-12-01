import {alignMarkedLines} from "./lyric-timeline.js";
self.onmessage = ({data}) => {
  const match=data.classic ? self.sioniClassicMatch : alignMarkedLines;
  self.postMessage(match(data.lines,data.words));
};
