import type { Metadata } from "next";
import PageHeader from "@/components/PageHeader";
import ArchitectureDiagram from "@/components/lab/ArchitectureDiagram";

// Internal page: how the website and the 8th Wall scan app fit together.
// Not linked anywhere and not indexed.
export const metadata: Metadata = {
  title: "Architecture",
  robots: { index: false, follow: false },
};

export default function ArchitectureLab() {
  return (
    <main>
      <PageHeader
        label="Internal"
        title="Architecture"
        line="The website and the 8th Wall scan app, the models on R2, and how each change reaches visitors."
      />
      <ArchitectureDiagram />
    </main>
  );
}
