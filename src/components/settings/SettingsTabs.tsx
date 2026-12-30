"use client";

import { useState } from "react";
import { ClosingFormSettings } from "@/components/settings/ClosingFormSettings";
import { DvicSettings } from "@/components/settings/DvicSettings";
import { SumSettings } from "@/components/settings/SumSettings";
import { Segmented } from "@/components/ui/Segmented";

/** One tab a setting. The others stay mounted, so a half-made change is there on the way back. */
export function SettingsTabs() {
  const [tab, setTab] = useState<"form" | "sum" | "dvic">("form");
  return (
    <div className="space-y-6">
      <Segmented
        role="tablist"
        ariaLabel="What to change"
        tone="brand"
        fill
        value={tab}
        onChange={setTab}
        options={[
          { key: "form", label: "Closing form" },
          { key: "sum", label: "SUM" },
          { key: "dvic", label: "DVIC" },
        ]}
      />
      <div className={tab === "form" ? "" : "hidden"}>
        <ClosingFormSettings />
      </div>
      <div className={tab === "sum" ? "" : "hidden"}>
        <SumSettings />
      </div>
      <div className={tab === "dvic" ? "" : "hidden"}>
        <DvicSettings />
      </div>
    </div>
  );
}
