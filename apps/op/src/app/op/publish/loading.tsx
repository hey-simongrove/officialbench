import { OpPageLoading } from "@/components/op/op-page-loading";

export default function Loading() {
  return (
    <OpPageLoading
      title="快照发布"
      subtitle="所有 C 端公开页面只读已发布快照。先生成不可变候选预览，分项核对目录信息、标价来源、探针事实与缺测原因后，再确认切换线上版本。"
    />
  );
}
