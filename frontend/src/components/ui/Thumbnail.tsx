import { useState } from "react";
import { FileWarning, LoaderCircle } from "lucide-react";
import { thumbnailUrl } from "@/api/client";
import { cn } from "@/lib/utils";

interface ThumbnailProps {
  documentId: string;
  page: number;
  className?: string;
  imageClassName?: string;
  alt?: string;
  eager?: boolean;
  version?: string;
  /** Requested image width bucket (server-side cache); omit for the default small thumb. */
  width?: number;
}

export function Thumbnail({
  documentId,
  page,
  className,
  imageClassName,
  alt,
  eager = false,
  version,
  width,
}: ThumbnailProps) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  return (
    <div className={cn("relative overflow-hidden bg-[#ede8dc]", className)}>
      {!loaded && !failed ? (
        <div className="absolute inset-0 grid place-items-center bg-[#f1ece0]">
          <LoaderCircle className="size-3.5 animate-spin text-[#b0a793]" aria-hidden="true" />
        </div>
      ) : null}
      {failed ? (
        <div className="absolute inset-0 grid place-items-center bg-[#f1ece0] text-[#a29a88]">
          <FileWarning className="size-5" aria-hidden="true" />
          <span className="sr-only">Preview unavailable</span>
        </div>
      ) : (
        <img
          src={thumbnailUrl(documentId, page, version, width)}
          alt={alt ?? `Page ${page}`}
          loading={eager ? "eager" : "lazy"}
          decoding="async"
          draggable={false}
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
          className={cn(
            "h-full w-full object-cover object-top transition-opacity duration-200",
            loaded ? "opacity-100" : "opacity-0",
            imageClassName,
          )}
        />
      )}
    </div>
  );
}
