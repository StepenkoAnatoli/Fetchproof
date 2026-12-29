---
url: https://cloud.google.com/pubsub/quotas
retrieved: 2026-12-29
command: firecrawl scrape https://cloud.google.com/pubsub/quotas --only-main-content --max-age 0 --format markdown,rawHtml --json
statusCode: 200
transport: firecrawl-cli
completeness: partial
omitted: Firecrawl reports the page ended at https://docs.cloud.google.com/pubsub/quotas, so the capture may be that page, not the one asked for
title: Pub/Sub quotas and limits  |  Google Cloud Documentation
---
# Pub/Sub quotas and limits    Stay organized with collections      Save and categorize content based on your preferences.

- On this page
- [View and manage quotas](https://docs.cloud.google.com/pubsub/quotas#viewing_quota_usage_and_managing_quota_limits)
- [Quota usage attribution](https://docs.cloud.google.com/pubsub/quotas#quota_usage_attribution)
- [Pub/Sub quotas](https://docs.cloud.google.com/pubsub/quotas#quotas)
- [Throughput quota units](https://docs.cloud.google.com/pubsub/quotas#throughput_quota_units)
- [Resource limits](https://docs.cloud.google.com/pubsub/quotas#resource_limits)
- [Use a service account for higher quotas](https://docs.cloud.google.com/pubsub/quotas#high-volume-operations)
- [Use locational endpoints to route requests](https://docs.cloud.google.com/pubsub/quotas#endpoints)
- [Quota mismatches](https://docs.cloud.google.com/pubsub/quotas#quota_mismatches)

Pub/Sub uses quotas and system limits to help maintain fairness and
reduce spikes in resource use. Quotas and system limits restrict how much of a
resource your Google Cloud projects, folders, and organizations can use.

_Quotas_ have default values, but you can typically request
adjustments. _System limits_ are fixed values that can't be changed.

In most cases, if you try to use more of a resource than its quota or system
limit allows, the system blocks access, and your task fails.

For more information about quotas and system limits, see the
[Cloud Quotas overview](https://docs.cloud.google.com/docs/quotas/overview).

## View and manage quotas

For a given project, you can use the
[IAM & admin quotas dashboard](https://console.cloud.google.com/iam-admin/quotas?project=_&service=pubsub.googleapis.com)
to view current quota limits and usage. You can also use this dashboard to do the following:

- Reduce your quota limits
- Initiate a process to apply for higher quota limits

For more information about monitoring and alerting on your quota usage, see
[Monitoring](https://docs.cloud.google.com/pubsub/docs/monitoring#quota).

## Quota usage attribution

For push subscriber throughput, quota usage is charged against the project that
contains the push subscription. This is the project that appears in the name of
the subscription.

For all other quotas, usage is charged against the project associated with the
credentials specified in the request. The quota usage is not charged against
the project that contains the requested resource.

For example: If a service account in project A sends a publish request to
publish to a topic in project B, the quota is charged to project A.
In some cases, you might want quota usage to be charged against another
project. You can use the `X-Goog-User-Project` system parameter to
change the project for quota attribution. For more information about `X-Goog-User-Project`,
see [System parameters](https://docs.cloud.google.com/apis/docs/system-parameters#definitions).

You can use gcloud CLI to set the project for quota attribution
for a specific request. The gcloud CLI sends
the `X-Goog-User-Project` request header.

You must have the `roles/serviceusage.serviceUsageConsumer` role
or a custom role with the `serviceusage.services.use` permission on the project
that you are going to use for quota attribution.

The following example shows how to get a list of subscriptions in the project
RESOURCE\_PROJECT while charging the _Administrator_
_operations_ quota against the project QUOTA\_PROJECT. Run
the following command in your Google Cloud CLI terminal:

```
gcloud pubsub subscriptions list --project= RESOURCE_PROJECT --billing-project= QUOTA_PROJECT
```

Replace `QUOTA_PROJECT` with the ID of the Google Cloud project against which you want to charge quota.

Note that in Pub/Sub, the billed project is always the one that
contains the resource. You can change the project only for quota attribution.

## Pub/Sub quotas

The quotas listed in the following table can be viewed and edited on a
per-project basis in the
[APIs and services quotas dashboard](https://console.cloud.google.com/apis/api/pubsub.googleapis.com/quotas?project=_).

Regional quotas are divided into 3 types:

- Large regions: `europe-west1`, `europe-west4`, `us-central1`,
`us-east1`, `us-east4`, `us-west1`, `us-west2`
- Medium regions: `asia-east1`, `asia-northeast1`,
`asia-southeast1`, `europe-west2`, `europe-west3`
- Small regions: all other regions

Exactly-once delivery quotas are region specific. Check the details for each region in the following table.

| Quota | Default quota limit | Description |
| --- | --- | --- |
| Publisher throughput per region | - 240,000,000 kB per minute (4 GB/s) in large regions<br>- 48,000,000 kB per minute (800 MB/s) in medium regions<br>- 12,000,000 kB per minute (200 MB/s) in small regions | `pubsub.googleapis.com/regionalpublisher`<br>Quota usage is based on the size of the published<br>`PubsubMessage`s:<br>- [PubsubMessage](https://docs.cloud.google.com/pubsub/docs/reference/rest/v1/PubsubMessage) (REST)<br>- [PubsubMessage](https://docs.cloud.google.com/pubsub/docs/reference/rpc/google.pubsub.v1#google.pubsub.v1.PubsubMessage) (RPC)<br>Multiple messages can be included in a single<br>publish request, and there is no additional quota charge per message. The size of the message, as calculated for<br>quota usage purposes, also includes the auto-generated<br>`message_id` field. |
| Pull subscriber throughput per region | - 240,000,000 kB per minute (4 GB/s) in large regions<br>- 48,000,000 kB per minute (800 MB/s) in medium regions<br>- 24,000,000 kB per minute (400 MB/s) in small regions | `pubsub.googleapis.com/regionalsubscriber`<br>Quota usage is based on the size of the returned<br>`PubsubMessage`s:<br>- [PubsubMessage](https://docs.cloud.google.com/pubsub/docs/reference/rest/v1/PubsubMessage) (REST)<br>- [PubsubMessage](https://docs.cloud.google.com/pubsub/docs/reference/rpc/google.pubsub.v1#google.pubsub.v1.PubsubMessage) (RPC)<br>The size of the message, as calculated for quota usage purposes, also includes the auto-generated<br>`message_id` field. |
| Acknowledger throughput per region | - 240,000,000 kB per minute (4 GB/s) in large regions<br>- 48,000,000 kB per minute (800 MB/s) in medium regions<br>- 24,000,000 kB per minute (400 MB/s) in small regions | `pubsub.googleapis.com/regionalacknowledger`<br>Quota usage is based on the size of `Acknowledge` and<br>`ModifyAckDeadline` requests:<br>- [AcknowledgeRequest](https://docs.cloud.google.com/pubsub/docs/reference/rpc/google.pubsub.v1#acknowledgerequest) (RPC)<br>- [ModifyAckDeadlineRequest](https://docs.cloud.google.com/pubsub/docs/reference/rpc/google.pubsub.v1#modifyackdeadlinerequest) (RPC) |
| Push subscriptions throughput per region | - 26,400,000 kB per minute (440 MB/s) in large regions<br>- 8,400,000 kB per minute (140 MB/s) in medium regions<br>- 2,400,000 kB per minute (40 MB/s) in small regions | `pubsub.googleapis.com/regionalpushsubscriber`<br>For [push delivery requests](https://docs.cloud.google.com/pubsub/docs/push) made to the<br>push endpoint, quota usage is based on the size of the<br>`PubsubMessage`s sent to the push endpoint. |
| [BigQuery subscriptions](https://docs.cloud.google.com/pubsub/docs/subscription-overview#push_pull)<br> throughput per region | - 240,000,000 kB per minute (4 GB/s) in large regions<br>- 48,000,000 kB per minute (800 MB/s) in medium regions<br>- 12,000,000 kB per minute (200 MB/s) in small regions | `pubsub.googleapis.com/regionalpushbigquerysubscriber`<br>For requests made to BigQuery,<br>quota usage is based on the size of the `PubsubMessage`s<br>sent to BigQuery. |
| [Cloud Storage subscriptions](https://docs.cloud.google.com/pubsub/docs/subscription-overview#push_pull)<br> throughput per region | - 240,000,000 kB per minute (4 GB/s) in large regions<br>- 48,000,000 kB per minute (800 MB/s) in medium regions<br>- 12,000,000 kB per minute (200 MB/s) in small regions | `pubsub.googleapis.com/regionalpushcloudstoragesubscriber`<br>For requests made to Cloud Storage,<br>quota usage is based on the size of the `PubsubMessage`s sent<br>to Cloud Storage. |
| [Bigtable subscriptions](https://docs.cloud.google.com/pubsub/docs/subscription-overview#push_pull) ( [Preview](https://cloud.google.com/products#product-launch-stages))<br> throughput per region | - 240,000,000 kB per minute (4 GB/s) in large regions<br>- 48,000,000 kB per minute (800 MB/s) in medium regions<br>- 12,000,000 kB per minute (200 MB/s) in small regions | `pubsub.googleapis.com/regionalpushbigtablesubscriber`<br>For requests made to Bigtable,<br>quota usage is based on the size of the `PubsubMessage`s<br>sent to Bigtable. |
| StreamingPull subscriber throughput per region | - 240,000,000 kB per minute (4 GB/s) in large regions<br>- 48,000,000 kB per minute (800 MB/s) in medium regions<br>- 24,000,000 kB per minute (400 MB/s) in small regions | `pubsub.googleapis.com/regionalstreamingpullsubscriber`<br>Quota usage is based on the size of the `PubsubMessage`s<br>streamed to the subscriber:<br>- [PubsubMessage](https://docs.cloud.google.com/pubsub/docs/reference/rest/v1/PubsubMessage) (REST)<br>- [PubsubMessage](https://docs.cloud.google.com/pubsub/docs/reference/rpc/google.pubsub.v1#google.pubsub.v1.PubsubMessage) (RPC)<br>Client Libraries use<br>[StreamingPull](https://docs.cloud.google.com/pubsub/docs/pull#streamingpull) operations<br>where possible. |
| Number of open StreamingPull connections per region | - 72,000 open connections at a time in large regions<br>- 48,000 open connections at a time in medium regions<br>- 24,000 open connections at a time in small regions | `pubsub.googleapis.com/regionalstreamingpullconnections`<br>The number of open StreamingPull connections at any given time.<br>See [StreamingPull](https://docs.cloud.google.com/pubsub/docs/pull#streamingpull). |
| Administrator operations | 6,000 per minute (100 ops/s) | `pubsub.googleapis.com/administrator`<br>Each administrator operation charges one unit against this quota.<br>Administrator operations include the following<br>[RPC methods](https://docs.cloud.google.com/pubsub/docs/reference/rpc):<br> <br>`IAMPolicy`: `GetIamPolicy`,<br>`SetIamPolicy`, `TestIamPermissions`<br>`Publisher`: `CreateTopic`,<br>`DeleteTopic`, `DetachSubscription`,<br>`GetTopic`, `ListTopics`,<br>`ListTopicSnapshots`, `ListTopicSubscriptions`,<br>`UpdateTopic`<br>`SchemaService`: `CommitSchema`,<br>`CreateSchema`, `DeleteSchema`,<br>`DeleteSchemaRevision`, `GetSchema`,<br>`ListSchemaRevisions`, `ListSchemas`,<br>`RollbackSchema`, `ValidateMessage`,<br>`ValidateSchema`<br>`Subscriber`: `CreateSnapshot`,<br>`CreateSubscription`, `DeleteSnapshot`,<br>`DeleteSubscription`, `GetSnapshot`,<br>`GetSubscription`, `ListSnapshots`,<br>`ListSubscriptions`, `ModifyPushConfig`,<br>`Seek`, `UpdateSnapshot`,<br>`UpdateSubscription` |
| Number of messages consumed from subscriptions with [exactly-once\<br>delivery](https://docs.cloud.google.com/pubsub/docs/exactly-once-delivery?) enabled per region | - 1,000,000 messages per minute in us-central1<br>- 700,000 messages per minute in us-east1<br>- 300,000 messages per minute in us-west1<br>- 180,000 messages per minute in other regions | `pubsub.googleapis.com/exactlyoncedeliveredmessagecount`<br>Quota usage is based on the number of<br>`PubsubMessage`s consumed by the subscriber:<br>- [PubsubMessage](https://docs.cloud.google.com/pubsub/docs/reference/rest/v1/PubsubMessage) (REST)<br>- [PubsubMessage](https://docs.cloud.google.com/pubsub/docs/reference/rpc/google.pubsub.v1#google.pubsub.v1.PubsubMessage) (RPC) |
| Number of messages acknowledged or whose deadline is extended<br> when using subscriptions with [exactly-once delivery](https://docs.cloud.google.com/pubsub/docs/exactly-once-delivery?) enabled per region | - 10,000,000 messages per minute in us-central1<br>- 7,000,000 messages per minute in us-east1<br>- 3,000,000 messages per minute in us-west1<br>- 1,800,000 messages per minute in other regions | `pubsub.googleapis.com/exactlyonceackcount`<br>Quota usage is based on the number of acknowledgment IDs in `Acknowledge` and<br>`ModifyAckDeadline` requests:<br>- [AcknowledgeRequest](https://docs.cloud.google.com/pubsub/docs/reference/rpc/google.pubsub.v1#acknowledgerequest) (RPC)<br>- [ModifyAckDeadlineRequest](https://docs.cloud.google.com/pubsub/docs/reference/rpc/google.pubsub.v1#modifyackdeadlinerequest) (RPC) |

## Throughput quota units

Throughput quota usage is measured in 1kB units. 1 kB is 1000 bytes. For
example, in a `PublishRequest` with 105 messages of 50 bytes each, the user data
size is `105 * 50 bytes = 5250 bytes`, so the quota usage is
`max(1kB, ceil(5250 bytes/1000)) = 6kB`.

## Resource limits

| Resource | Limits |
| --- | --- |
| Project | 10,000 topics<br> 10,000 attached or detached subscriptions<br> 5,000 snapshots<br> 10,000 schemas |
| Topic | 10,000 attached subscriptions<br> 5,000 attached snapshots<br> If [topic message retention](https://docs.cloud.google.com/pubsub/docs/replay-overview#topic_message_retention)<br> is configured, messages published to a topic can be retained in persistent<br> storage for up to 31 days from the time of publication. |
| Subscription | By default, [retains unacknowledged messages](https://docs.cloud.google.com/pubsub/docs/subscription-properties#message-retention-duration)<br> in persistent storage for 7<br> days from the time of publication. There is no limit on the<br> **number** of retained messages.<br> If subscribers don't use a subscription, the subscription expires.<br> The default expiration period is 31 days. |
| Schema | Schema size (the `definition` field): 300KB<br> Revisions per schema: 20 |
| Publish request | 10MB (total size)<br> 1,000 messages |
| Message | Message size (the `data` field): 10MB<br> Attributes per message: 100<br> Attribute key size: 256 bytes<br> Attribute value size: 1024 bytes |
| StreamingPull streams | 10 MBps per open stream |
| Unary Pull response | Maximum number of messages in Pull response: 1000 <br> Maximum size of Pull response: 10 MB |
| Pull/StreamingPull messages | The service might impose limits on the total number of outstanding<br> StreamingPull messages per connection. If you run into such limits, increase<br> the rate at which you acknowledge messages and the number of connections you<br> use. |
| Acknowledge and ModifyAckDeadline requests | 512 KB (total size) |
| Ordering keys | If messages have<br> [ordering keys](https://docs.cloud.google.com/pubsub/docs/publisher#using_ordering_keys),<br> the maximum publisher throughput is 1 MBps for each ordering key. |
| Cloud Storage bucket objects | When using Cloud Storage import topics, the limit for the<br> number of objects in a bucket is 50 million. |

## Use a service account for higher quotas

If you use the Google Cloud CLI tool with a normal user account (that is, a
non-service account), Pub/Sub operations are limited to a rate
suitable for manual operations. Rates in excess of this limit results in the
[RESOURCE\_EXHAUSTED](https://docs.cloud.google.com/pubsub/docs/error-codes#resource-exhausted) error. The
solution is to make sure that you are using service account credentials. If you
want to use credentials from the gcloud CLI for automation,
[activate a service account](https://docs.cloud.google.com/sdk/gcloud/reference/auth/activate-service-account)
for your Pub/Sub operations.

## Use locational endpoints to route requests

If you have additional quota in particular regions, you can route requests to
these regions using
[locational Pub/Sub endpoints](https://docs.cloud.google.com/pubsub/docs/reference/service_apis_overview#service_endpoints).
When you publish messages to a global endpoint, the Pub/Sub
service might route traffic to a region that does not have sufficient quota.

In regions where quota increase requests have been granted, shifting traffic
among the different types of endpoints might result in not immediately having
access to all of the granted capacity.

## Quota mismatches

Quota mismatches can happen when published or received messages are smaller than
1000 bytes. For example:

- If you publish 10 500-byte messages in separate requests, your publisher
quota usage will be 10,000 bytes. This is because messages that are smaller than
1000 bytes are automatically rounded up to the next 1000-byte increment.

- If you receive those 10 messages in a single pull response, your
subscriber quota usage might be only 5 kB, since the actual
size of each message is combined to determine the overall quota.

- The inverse is also true. The subscriber quota usage might be greater than
the publisher quota usage if you publish multiple messages in a single publish
request or receive the messages in separate Pull requests.


Was this helpful?
