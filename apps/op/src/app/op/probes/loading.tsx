import { OpPageLoading } from "@/components/op/op-page-loading";

export default function Loading() {
  return (
    <OpPageLoading
      title="探针与复核"
      subtitle="按站点、模型与任务来源检索历史探测任务与脱敏 Trace。手动复核会创建独立任务并产生真实上游 API 费用，不覆盖原定时样本分母。"
    />
  );
}
