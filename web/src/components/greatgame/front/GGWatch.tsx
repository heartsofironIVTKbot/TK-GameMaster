import { Play } from "lucide-react";

/**
 * The trailer and the draft: each video's own YouTube picture. A click opens it
 * on YouTube; nothing plays here, for copyright reasons.
 */
const VIDEOS = [
  { id: "PhHrao8SU2M", title: "The trailer", text: "What the Great Game 2026 is about" },
  { id: "LNdISsqZgts", title: "The draft", text: "How the seven teams came together" },
];

export default function GGWatch() {
  return (
    <div className="ggf-watch">
      {VIDEOS.map((video) => (
        <a key={video.id} className="ggf-video" href={`https://www.youtube.com/watch?v=${video.id}`} target="_blank" rel="noreferrer">
          <span className="ggf-video-picture">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`https://i.ytimg.com/vi/${video.id}/maxresdefault.jpg`} alt="" width={1280} height={720} loading="lazy" referrerPolicy="no-referrer" />
            <span className="ggf-video-play" aria-hidden>
              <Play size={30} fill="currentColor" />
            </span>
          </span>
          <span className="ggf-video-text">
            <b>{video.title}</b>
            <span>{video.text}</span>
            <small>Watch on YouTube</small>
          </span>
        </a>
      ))}
    </div>
  );
}
