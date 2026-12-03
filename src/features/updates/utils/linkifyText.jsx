const URL_REGEX = /(https?:\/\/[^\s<>"']+)/gi;

export function LinkifiedText({ text }) {
  if (!text || typeof text !== "string") return null;

  const parts = text.split(URL_REGEX);
  return parts.map((part, idx) => {
    if (/^https?:\/\//i.test(part)) {
      const cleanUrl = part.replace(/[),.!?;:]+$/, "");
      const trailing = part.slice(cleanUrl.length);
      return (
        <span key={idx}>
          <a
            href={cleanUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold text-blue-700 underline decoration-blue-400 underline-offset-2 break-all hover:text-blue-900"
          >
            {cleanUrl}
          </a>
          {trailing}
        </span>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}
