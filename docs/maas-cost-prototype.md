# MAAS 成本原型交接

- 项目详情的基本信息展示 MAAS 租户名和按刊例价统计的累计金额。项目费用导出按「批次名称 + 批次 ID」搜索和多选，所选批次的全量请求明细合成一份 CSV。
- 批次成本详情复用现有弹窗，独立展示 MAAS 总金额、请求总数、费用补齐进度和预计耗时。每次打开读取一次进度。导出覆盖全批次，尚未出账时二次确认，待出账行的费用字段留空。
- 流式执行器在批次成本详情按时间范围异步查询，展示数据更新时间和待同步提示。每个批次对应一个 Key，前台查询只选时间。
- Key 达到租户上限时，操作后显示短暂提示，具体原因保留在失败详情。
- 租户演示模拟自动创建和绑定的界面结果。业务触发时机以 PRD 为准，平台在项目首次 MAAS 请求发出前自动创建租户、应用默认权重并绑定。

## 与批次分支原型的交界

`batch-detail-page.tsx`、`batch-detail.css`、`batch-common-controls.tsx`、`project-detail-page.tsx` 和 `executor-workbench.tsx` 是共享文件。保留双方各自新增的入口和样式。MAAS 的批次、流式查询和失败重试限制都由演示条件隔离。费用查询、样例数据和项目导出主要集中在 `maas-cost-demo.ts`、`maas-stream-cost-demo.ts`、`maas-stream-cost.tsx` 和 `project-maas-export.tsx`。

`delivery.ts` 提取了共用的 CSV 序列化函数，交付文件仍沿用原有列、排序和转义规则。
