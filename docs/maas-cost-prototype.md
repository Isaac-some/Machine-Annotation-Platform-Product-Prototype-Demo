# MAAS 成本原型交接

- 项目详情的基本信息展示 MAAS 租户名和按刊例价统计的累计金额。项目费用导出按「批次名称 + 批次 ID」搜索和多选，所选批次的全量请求明细合成一份 CSV。
- 批次成本详情复用现有弹窗，独立展示 MAAS 总金额、请求总数、费用补齐进度和预计耗时。每次打开读取一次进度。导出覆盖全批次，尚未出账时二次确认，待出账行的费用字段留空。
- 流式执行器在批次成本详情按时间范围异步查询，展示数据更新时间和待同步提示。每个批次对应一个 Key，前台查询只选时间。
- Key 达到租户上限时，操作后显示短暂提示，具体原因保留在失败详情。
- 租户演示模拟自动创建和绑定的界面结果。业务触发时机以 PRD 为准，平台在项目首次 MAAS 请求发出前自动创建租户、应用默认权重并绑定。

## 与批次分支原型的交界

`batch-detail-page.tsx`、`batch-detail.css`、`batch-common-controls.tsx`、`project-detail-page.tsx` 和 `executor-workbench.tsx` 是共享文件。保留双方各自新增的入口和样式。MAAS 的批次、流式查询和失败重试限制都由演示条件隔离。费用查询、样例数据和项目导出主要集中在 `maas-cost-demo.ts`、`maas-stream-cost-demo.ts`、`maas-stream-cost.tsx` 和 `project-maas-export.tsx`。

`delivery.ts` 提取了共用的 CSV 序列化函数，交付文件仍沿用原有列、排序和转义规则。

## 批次详情交付区同步

- MaaS 通用布局首次进入远端 [`8fa037d`](https://github.com/Isaac-some/Machine-Annotation-Platform-Product-Prototype-Demo/commit/8fa037da96a7dc0b3006be943f447ad98998f3f5)。当时「失败、被过滤和未处理记录」仅对 MaaS 演示可见，其他入口继续在底部交付卡显示旧的导出和记录按钮。
- [`22d6cc3`](https://github.com/Isaac-some/Machine-Annotation-Platform-Product-Prototype-Demo/commit/22d6cc3ba54e7dff323b01aa370378be7658f192)继承了该条件，并统一了分支的批次状态。该提交的批次详情差异位于状态和运行控制区，底部交付区未被改写。
- 普通批次、执行器和 MaaS 演示共用底部布局。交付卡提供已生成文件的复制、下载，异常记录从独立入口查看。批次进度区的「导出」和「记录」只在独立的交付导出演示中显示。MaaS 费用从成本详情查看和导出。
