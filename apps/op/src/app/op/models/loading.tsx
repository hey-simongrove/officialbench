import { OpPageLoading } from "@/components/op/op-page-loading";

export default function Loading() {
  return (
    <OpPageLoading
      title="模型目录"
      subtitle="维护评测模型目录、「允许中转探测」与「首页展示」独立开关，以及公开数据源标识映射。保存配置不触发即时付费请求。"
    />
  );
}
