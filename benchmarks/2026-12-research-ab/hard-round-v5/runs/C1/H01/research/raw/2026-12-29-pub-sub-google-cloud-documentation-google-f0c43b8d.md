---
url: https://docs.cloud.google.com/pubsub/quotas?hl=zh-cn
retrieved: 2026-12-29
command: firecrawl scrape https://docs.cloud.google.com/pubsub/quotas?hl=zh-cn --only-main-content --max-age 0 --format markdown,rawHtml --json
statusCode: 200
transport: firecrawl-cli
completeness: full
title: Pub/Sub 配额和限制  |  Google Cloud Documentation
---
![](https://docs.cloud.google.com/_static/images/translated.svg?hl=zh-cn)

Google 会使用 AI 技术将内容翻译成您偏好的语言。AI 翻译可能包含错误。


# Pub/Sub 配额和限制    使用集合让一切井井有条      根据您的偏好保存内容并对其进行分类。

- 本页内容
- [查看和管理配额](https://docs.cloud.google.com/pubsub/quotas?hl=zh-cn#viewing_quota_usage_and_managing_quota_limits)
- [配额用量归因](https://docs.cloud.google.com/pubsub/quotas?hl=zh-cn#quota_usage_attribution)
- [Pub/Sub 配额](https://docs.cloud.google.com/pubsub/quotas?hl=zh-cn#quotas)
- [吞吐量配额单位](https://docs.cloud.google.com/pubsub/quotas?hl=zh-cn#throughput_quota_units)
- [资源限制](https://docs.cloud.google.com/pubsub/quotas?hl=zh-cn#resource_limits)
- [使用服务账号可获得更高的配额](https://docs.cloud.google.com/pubsub/quotas?hl=zh-cn#high-volume-operations)
- [使用位置端点路由请求](https://docs.cloud.google.com/pubsub/quotas?hl=zh-cn#endpoints)
- [配额不匹配](https://docs.cloud.google.com/pubsub/quotas?hl=zh-cn#quota_mismatches)

Pub/Sub 使用配额和系统限制来帮助确保公平性并减少资源使用量激增。配额和系统限制会限制您的 Google Cloud 项目、文件夹和组织可以使用的资源量。

配额具有默认值，但您通常可以申请调整。系统限制是无法更改的固定值。

在大多数情况下，如果您尝试使用的资源超出其配额或系统限制允许的范围，系统会阻止访问，并且您的任务会失败。

如需详细了解配额和系统限制，请参阅 [Cloud 配额概览](https://docs.cloud.google.com/docs/quotas/overview?hl=zh-cn)。

## 查看和管理配额

对于给定项目，您可以使用 [IAM 和管理配额信息中心](https://console.cloud.google.com/iam-admin/quotas?project=_&%3Bservice=pubsub.googleapis.com&hl=zh-cn) 来查看当前配额限制和用量。您还可以使用此信息中心执行以下操作：

- 降低配额限制
- 申请更高配额限制

如需详细了解如何监控配额使用情况并发出提醒，请参阅 [监控](https://docs.cloud.google.com/pubsub/docs/monitoring?hl=zh-cn#quota)。

## 配额用量归因

对于推送订阅者吞吐量，系统会针对包含推送订阅的项目收取配额用量费用。这是显示在订阅名称中的项目。

对于所有其他配额，用量会计入与请求中指定的凭据关联的项目。配额用量不会计入包含所请求资源的项目。

例如：如果项目 A 中的服务账号发送一个发布请求，发布到项目 B 中的主题，系统会将此请求计入项目 A 的配额。
在某些情况下，您可能希望将配额用量计入另一个项目。您可以使用 `X-Goog-User-Project` 系统参数更改配额归因的项目。如需详细了解 `X-Goog-User-Project`，请参阅 [系统参数](https://docs.cloud.google.com/apis/docs/system-parameters?hl=zh-cn#definitions)。

您可以使用 gcloud CLI 为特定请求设置配额归因项目。gcloud CLI 会发送 `X-Goog-User-Project` 请求标头。

您必须在要用于配额归因的项目中拥有 `roles/serviceusage.serviceUsageConsumer` 角色或具有 `serviceusage.services.use` 权限的自定义角色。

以下示例展示了如何获取项目 RESOURCE\_PROJECT 中的订阅列表，同时针对项目 QUOTA\_PROJECT 扣减 _管理员操作_ 配额。在 Google Cloud CLI 终端中运行以下命令：

```
gcloud pubsub subscriptions list --project= RESOURCE_PROJECT --billing-project= QUOTA_PROJECT
```

将 `QUOTA_PROJECT` 替换为您要从中扣除配额的 Google Cloud 项目的 ID。

请注意，在 Pub/Sub 中，计费项目始终是包含资源的项目。您只能更改配额归因的项目。

## Pub/Sub 配额

在 [API 和服务配额信息中心](https://console.cloud.google.com/apis/api/pubsub.googleapis.com/quotas?project=_&hl=zh-cn) 中可以按项目查看和修改下表中列出的配额。

区域配额分为 3 种类型：

- 大型区域：`europe-west1`、`europe-west4`、`us-central1`、`us-east1`、`us-east4`、`us-west1`、`us-west2`
- 中等区域：`asia-east1`、`asia-northeast1`、`asia-southeast1`、`europe-west2`、`europe-west3`
- 较小区域：所有其他区域

“仅传送一次”配额因区域而异。请在下表中查看每个区域的详细信息。

| 配额 | 默认配额限制 | 说明 |
| --- | --- | --- |
| 每个区域的发布者吞吐量 | - 较大区域：2.4 亿 kB/分钟（4 GB/秒）<br>- 中等区域：4800 万 kB/分钟（800 MB/秒）<br>- 较小区域：1200 万 kB/分钟（200 MB/秒） | `pubsub.googleapis.com/regionalpublisher`<br>配额用量按发布的 `PubsubMessage` 大小计算：<br>- [PubsubMessage](https://docs.cloud.google.com/pubsub/docs/reference/rest/v1/PubsubMessage?hl=zh-cn) (REST)<br>- [PubsubMessage](https://docs.cloud.google.com/pubsub/docs/reference/rpc/google.pubsub.v1?hl=zh-cn#google.pubsub.v1.PubsubMessage) (RPC)<br>单个发布请求中可以包含多条消息，系统不会再另外按每条消息计算配额。消息的大小（出于配额使用目的而计算）还包括自动生成的 `message_id` 字段。 |
| 每个区域的拉取订阅者吞吐量 | - 较大区域：2.4 亿 kB/分钟（4 GB/秒）<br>- 中等区域：4800 万 kB/分钟（800 MB/秒）<br>- 较小区域：2400 万 kB/分钟（400 MB/秒） | `pubsub.googleapis.com/regionalsubscriber`<br>配额用量按返回的 `PubsubMessage` 大小计算：<br>- [PubsubMessage](https://docs.cloud.google.com/pubsub/docs/reference/rest/v1/PubsubMessage?hl=zh-cn) (REST)<br>- [PubsubMessage](https://docs.cloud.google.com/pubsub/docs/reference/rpc/google.pubsub.v1?hl=zh-cn#google.pubsub.v1.PubsubMessage) (RPC)<br>消息的大小（出于配额使用目的而计算）还包括自动生成的 `message_id` 字段。 |
| 每个区域的 Acknowledger 吞吐量 | - 较大区域：2.4 亿 kB/分钟（4 GB/秒）<br>- 中等区域：4800 万 kB/分钟（800 MB/秒）<br>- 较小区域：2400 万 kB/分钟（400 MB/秒） | `pubsub.googleapis.com/regionalacknowledger`<br>配额用量按 `Acknowledge` 和 `ModifyAckDeadline` 请求的大小计算：<br>- [AcknowledgeRequest](https://docs.cloud.google.com/pubsub/docs/reference/rpc/google.pubsub.v1?hl=zh-cn#acknowledgerequest) (RPC)<br>- [ModifyAckDeadlineRequest](https://docs.cloud.google.com/pubsub/docs/reference/rpc/google.pubsub.v1?hl=zh-cn#modifyackdeadlinerequest) (RPC) |
| 每个区域的推送订阅吞吐量 | - 较大区域：2,640 万 kB/分钟（440 MB/秒）<br>- 中等区域：840 万 kB/分钟（140 MB/秒）<br>- 较小区域：240 万 kB/分钟（40 MB/秒） | `pubsub.googleapis.com/regionalpushsubscriber`<br>对于向推送端点发出的 [推送传送请求](https://docs.cloud.google.com/pubsub/docs/push?hl=zh-cn)，配额用量按发送到推送端点的 `PubsubMessage` 大小计算。 |
| 每个区域的 [BigQuery 订阅](https://docs.cloud.google.com/pubsub/docs/subscription-overview?hl=zh-cn#push_pull) 吞吐量 | - 较大区域：2.4 亿 kB/分钟（4 GB/秒）<br>- 中等区域：4800 万 kB/分钟（800 MB/秒）<br>- 较小区域：1200 万 kB/分钟（200 MB/秒） | `pubsub.googleapis.com/regionalpushbigquerysubscriber`<br>对于向 BigQuery 发出的请求，配额用量取决于发送到 BigQuery 的 `PubsubMessage` 的大小。 |
| 每个区域的 [Cloud Storage 订阅](https://docs.cloud.google.com/pubsub/docs/subscription-overview?hl=zh-cn#push_pull) 吞吐量 | - 较大区域：2.4 亿 kB/分钟（4 GB/秒）<br>- 中等区域：4800 万 kB/分钟（800 MB/秒）<br>- 较小区域：1200 万 kB/分钟（200 MB/秒） | `pubsub.googleapis.com/regionalpushcloudstoragesubscriber`<br>对于向 Cloud Storage 发出的请求，配额用量取决于发送到 Cloud Storage 的 `PubsubMessage` 的大小。 |
| 每个区域的 [Bigtable 订阅](https://docs.cloud.google.com/pubsub/docs/subscription-overview?hl=zh-cn#push_pull)（ [预览版](https://cloud.google.com/products?hl=zh-cn#product-launch-stages)）吞吐量 | - 较大区域：2.4 亿 kB/分钟（4 GB/秒）<br>- 中等区域：4800 万 kB/分钟（800 MB/秒）<br>- 较小区域：1200 万 kB/分钟（200 MB/秒） | `pubsub.googleapis.com/regionalpushbigtablesubscriber`<br>对于向 Bigtable 发出的请求，配额用量取决于发送到 Bigtable 的 `PubsubMessage` 的大小。 |
| 每个区域的 StreamingPull 订阅者吞吐量 | - 较大区域：2.4 亿 kB/分钟（4 GB/秒）<br>- 中等区域：4800 万 kB/分钟（800 MB/秒）<br>- 较小区域：2400 万 kB/分钟（400 MB/秒） | `pubsub.googleapis.com/regionalstreamingpullsubscriber`<br>配额用量按流式传输到订阅者的 `PubsubMessage` 大小计算：<br>- [PubsubMessage](https://docs.cloud.google.com/pubsub/docs/reference/rest/v1/PubsubMessage?hl=zh-cn) (REST)<br>- [PubsubMessage](https://docs.cloud.google.com/pubsub/docs/reference/rpc/google.pubsub.v1?hl=zh-cn#google.pubsub.v1.PubsubMessage) (RPC)<br>客户端库会尽可能使用 [StreamingPull](https://docs.cloud.google.com/pubsub/docs/pull?hl=zh-cn#streamingpull) 操作。 |
| 每个区域内打开的 StreamingPull 连接数 | - 较大区域：同时可打开 72000 个连接<br>- 在中型区域中，同时打开的连接数为 48,000 个<br>- 较小区域：同时可打开 24000 个连接 | `pubsub.googleapis.com/regionalstreamingpullconnections`<br>在任何给定时间打开的 StreamingPull 连接数。<br>请参阅 [StreamingPull](https://docs.cloud.google.com/pubsub/docs/pull?hl=zh-cn#streamingpull)。 |
| 管理员操作 | 每分钟 6000 次（100 次操作/秒） | `pubsub.googleapis.com/administrator`<br>每项管理员操作都会消耗此配额的一个单位。<br>管理员操作包括以下 [RPC 方法](https://docs.cloud.google.com/pubsub/docs/reference/rpc?hl=zh-cn)：<br> <br>`IAMPolicy`：`GetIamPolicy`，<br>`SetIamPolicy`，`TestIamPermissions`<br>`Publisher`：`CreateTopic`、`DeleteTopic`、`DetachSubscription`、`GetTopic`、`ListTopics`、`ListTopicSnapshots`、`ListTopicSubscriptions`、`UpdateTopic`<br>`SchemaService`：`CommitSchema`、`CreateSchema`、`DeleteSchema`、`DeleteSchemaRevision`、`GetSchema`、`ListSchemaRevisions`、`ListSchemas`、`RollbackSchema`、`ValidateMessage`、`ValidateSchema`<br>`Subscriber`：`CreateSnapshot`、`CreateSubscription`、`DeleteSnapshot`、`DeleteSubscription`、`GetSnapshot`、`GetSubscription`、`ListSnapshots`、`ListSubscriptions`、`ModifyPushConfig`、`Seek`、`UpdateSnapshot`、`UpdateSubscription` |
| 每个区域中从启用了 [正好一次传送](https://docs.cloud.google.com/pubsub/docs/exactly-once-delivery?hl=zh-cn) 的订阅中使用的消息数 | - 在 us-central1 中每分钟 1,000,000 条消息<br>- us-east1 中每分钟 700,000 条消息<br>- us-west1 中每分钟 300,000 条消息<br>- 其他区域：每分钟 180,000 条消息 | `pubsub.googleapis.com/exactlyoncedeliveredmessagecount`<br>配额用量基于订阅者使用的 `PubsubMessage` 数量：<br>- [PubsubMessage](https://docs.cloud.google.com/pubsub/docs/reference/rest/v1/PubsubMessage?hl=zh-cn) (REST)<br>- [PubsubMessage](https://docs.cloud.google.com/pubsub/docs/reference/rpc/google.pubsub.v1?hl=zh-cn#google.pubsub.v1.PubsubMessage) (RPC) |
| 使用启用了 [仅传送一次](https://docs.cloud.google.com/pubsub/docs/exactly-once-delivery?hl=zh-cn) 的订阅时，每个区域确认或延长截止日期的消息数量 | - 在 us-central1 中每分钟 10,000,000 条消息<br>- us-east1 区域每分钟 7,000,000 条消息<br>- us-west1 区域：每分钟 3,000,000 条消息<br>- 其他区域：每分钟 180 万条消息 | `pubsub.googleapis.com/exactlyonceackcount`<br>配额用量基于 `Acknowledge` 和 `ModifyAckDeadline` 请求中的确认 ID 数量：<br>- [AcknowledgeRequest](https://docs.cloud.google.com/pubsub/docs/reference/rpc/google.pubsub.v1?hl=zh-cn#acknowledgerequest) (RPC)<br>- [ModifyAckDeadlineRequest](https://docs.cloud.google.com/pubsub/docs/reference/rpc/google.pubsub.v1?hl=zh-cn#modifyackdeadlinerequest) (RPC) |

## 吞吐量配额单位

吞吐量配额使用量以 1 kB 为单位计量。1 kB 为 1000 个字节。例如，如果某个 `PublishRequest` 包含 105 条消息，每条消息的大小为 50 个字节，用户数据大小为 `105 * 50 bytes = 5250 bytes`，则配额使用量为 `max(1kB, ceil(5250 bytes/1000)) = 6kB`。

## 资源限制

| 资源 | 限制 |
| --- | --- |
| 项目 | 10000 个主题<br> 10000 个附加或分离的订阅<br> 5000 个快照<br> 10000 个架构 |
| 主题 | 10000 个附加的订阅<br>5000 个附加的快照<br>如果配置了 [主题消息保留](https://docs.cloud.google.com/pubsub/docs/replay-overview?hl=zh-cn#topic_message_retention) 功能，则发布到主题的消息可以自发布之时起在永久性存储中保留 31 天。 |
| 订阅 | 默认情况下，从发布之时起，在永久性存储空间中 [保留未确认的消息](https://docs.cloud.google.com/pubsub/docs/subscription-properties?hl=zh-cn#message-retention-duration) 7 天。保留的消息 **数量** 没有限制。<br> 如果订阅者不使用订阅，订阅就会过期。<br> 默认有效期为 31 天。 |
| 架构 | 架构大小（`definition` 字段）：300KB<br>每个架构的修订版本数：20 |
| 发布请求 | 10 MB（总大小）<br>1000 条消息 |
| 消息 | 消息大小（`data` 字段）：10 MB<br>每条消息的特性数目：100<br>特性键大小：256 字节<br>特性值大小：1024 字节 |
| StreamingPull 流 | 每个打开的流 10 MBps |
| 一元拉取响应 | 拉取响应中的消息数量上限：1000 <br> 拉取响应的大小上限：10 MB |
| 拉取/StreamingPull 消息 | 该服务可能会对每个连接的未完成 StreamingPull 消息总数施加限制。如果遇到此类限制，请提高您确认消息的速率并增加使用的连接数。 |
| Acknowledge 和 ModifyAckDeadline 请求 | 512 KB（总大小） |
| 排序键 | 如果消息具有 [排序键](https://docs.cloud.google.com/pubsub/docs/publisher?hl=zh-cn#using_ordering_keys)，则每个排序键的发布者吞吐量上限为 1 MBps。 |
| Cloud Storage 存储桶对象 | 使用 Cloud Storage 导入主题时，存储桶中的对象数量上限为 5, 000 万。 |

## 使用服务账号可获得更高的配额

如果您将 Google Cloud CLI 工具与普通用户账号（即非服务账号）搭配使用，则系统会将 Pub/Sub 操作限制为适合手动操作的速率。超过此限制的速率将导致 [RESOURCE\_EXHAUSTED](https://docs.cloud.google.com/pubsub/docs/error-codes?hl=zh-cn#resource-exhausted) 错误。解决此问题的方案是确保您使用的是服务账号凭据。如果您希望使用 gcloud CLI 提供的凭据实现自动化，请为您的 Pub/Sub 操作 [激活服务账号](https://docs.cloud.google.com/sdk/gcloud/reference/auth/activate-service-account?hl=zh-cn)。

## 使用位置端点路由请求

如果您在特定区域有额外配额，则可以使用 [位置 Pub/Sub 端点](https://docs.cloud.google.com/pubsub/docs/reference/service_apis_overview?hl=zh-cn#service_endpoints) 将请求路由到这些区域。将消息发布到全球端点时，Pub/Sub 服务可能会将流量路由到配额不足的区域。

在配额增加请求已获批准的区域中，在不同类型的端点之间转移流量可能会导致无法立即访问所有已获批准的容量。

## 配额不匹配

发布或接收的消息小于 1000 字节时，可能会发生配额不匹配问题。例如：

- 如果分别在不同的请求中发布 10 条 500 字节的消息，则发布者配额用量将为 10000 个字节。这是因为小于 1000 字节的消息会自动向上取整到下一个 1000 字节增量。

- 如果您在单个拉取响应中收到这 10 条消息，则您的订阅者配额用量可能仅为 5 kB，因为系统会将每条消息的实际大小加总来确定总体配额。

- 反之亦然。如果您在单个发布请求中发布多条消息，或者分别在不同的拉取请求中接收消息，则订阅者配额用量可能会大于发布者配额用量。


该内容对您有帮助吗？
