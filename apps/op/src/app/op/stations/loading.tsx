import { OpPageLoading } from "@/components/op/op-page-loading";

export default function Loading() {
  return (
    <OpPageLoading
      title="中转站管理"
      subtitle="目录从空起步，由站长逐站录入。新建站点默认停用，需完成「端点核验 → 建模型映射 → 写入本模型 Key → 应用映射 → 启用站点」后才进入探针队列。"
    />
  );
}
