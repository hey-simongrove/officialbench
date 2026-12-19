"use client";

import React, { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useSnapshot } from "@/components/snapshot-provider";
import {
  getDefaultModelId,
  getHomeModelTabs,
} from "@/components/home/home-snapshot-helpers";
import { HomeHero } from "@/components/home/home-hero";
import { ModelScatterCompare } from "@/components/home/model-scatter-compare";
import { LeaderboardWorkbench } from "@/components/home/leaderboard-workbench";
import { HomeContentZones } from "@/components/home/home-content-zones";

export function HomeExperience() {
  const snapshot = useSnapshot();
  const searchParams = useSearchParams();
  const [selectedModel, setSelectedModel] = useState<string>(() => {
    const qModel = searchParams.get("model");
    if (qModel && getHomeModelTabs(snapshot).some((m) => m.id === qModel)) {
      return qModel;
    }
    return getDefaultModelId(snapshot);
  });

  useEffect(() => {
    const tabs = getHomeModelTabs(snapshot);
    const qModel = searchParams.get("model");
    if (qModel && tabs.some((m) => m.id === qModel)) {
      setSelectedModel(qModel);
      return;
    }
    if (tabs.length > 0 && !tabs.some((m) => m.id === selectedModel)) {
      setSelectedModel(getDefaultModelId(snapshot));
    }
  }, [searchParams, snapshot, selectedModel]);

  return (
    <div className="relative min-w-0 overflow-x-clip">
      {/* Frozen Hero */}
      <HomeHero selectedModel={selectedModel} />

      {/* Below-hero content zones (Modules 1–6) */}
      <div className="relative z-10">
        {/* Module 1: 同一模型，各站与官直概览 */}
        <ModelScatterCompare
          selectedModel={selectedModel}
          onSelectModel={setSelectedModel}
        />

        {/* Module 2: 按模型找站 */}
        <LeaderboardWorkbench
          selectedModel={selectedModel}
          onSelectModel={setSelectedModel}
        />

        {/* Modules 3–6: 性价比与延迟 / 功能支持程度 / 评测方案 / 收录规则 */}
        <HomeContentZones
          selectedModel={selectedModel}
          onSelectModel={setSelectedModel}
        />
      </div>
    </div>
  );
}
