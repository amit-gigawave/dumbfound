import Image from "next/image";
import { ExternalLink } from "lucide-react";

/**
 * The diagram of both sites (the website and the 8th Wall scan app) and how
 * they connect. The picture is docs/architecture-overview.png, copied to
 * public/lab/; regenerate both with the script in docs/ (see docs/scan-8thwall.md).
 * It is wide, so on a phone it scrolls sideways instead of shrinking to nothing.
 */
export default function ArchitectureDiagram({
  src = "/lab/architecture-overview.png",
  width = 2000,
  height = 1840,
}: {
  src?: string;
  width?: number;
  height?: number;
}) {
  return (
    <figure className="mx-auto max-w-[2000px] px-[clamp(16px,4vw,40px)] py-8">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <figcaption className="text-[14px] text-stone">
          The website, the scan app and R2, and how they connect.
        </figcaption>
        <a
          href={src}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 text-[14px] underline underline-offset-4 hover:text-accent"
        >
          Open full size <ExternalLink size={14} aria-hidden />
        </a>
      </div>
      <div className="overflow-x-auto rounded-[14px] border border-rule bg-[#f7f6f3]">
        <Image
          unoptimized
          src={src}
          alt="Architecture of the Sculpted India website and its 8th Wall scan app: visitors, the website, the scan app, Cloudflare R2 public and private buckets, the studio PC and the deploy paths."
          width={width}
          height={height}
          priority
          className="h-auto w-full min-w-[900px]"
        />
      </div>
    </figure>
  );
}
