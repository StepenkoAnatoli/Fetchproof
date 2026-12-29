---
url: https://learn.microsoft.com/en-us/azure/azure-functions/functions-geo-disaster-recovery
retrieved: 2026-12-29
command: firecrawl scrape https://learn.microsoft.com/en-us/azure/azure-functions/functions-geo-disaster-recovery --only-main-content --max-age 0 --format markdown,rawHtml --json
statusCode: 200
transport: firecrawl-cli
completeness: partial
omitted: Firecrawl reports the page ended at https://learn.microsoft.com/en-us/azure/reliability/reliability-functions, so the capture may be that page, not the one asked for
title: Reliability in Azure Functions | Microsoft Learn
---
* * *

Note

Access to this page requires authorization. You can try [signing in](https://learn.microsoft.com/en-us/azure/reliability/reliability-functions?pivots=flex-consumption#) or changing directories.


Access to this page requires authorization. You can try changing directories.


# Reliability in Azure Functions

[Azure Functions](https://learn.microsoft.com/en-us/azure/azure-functions/functions-overview) is an event-driven compute service that runs small blocks of code, or _functions_, without explicit infrastructure provisioning or management. Functions can respond to events such as HTTP requests, timers, queue messages, and changes in other Azure services. This capability makes Functions well-suited for data processing, system integration, and background tasks.

When you use Azure, [reliability is a shared responsibility](https://learn.microsoft.com/en-us/azure/reliability/concept-shared-responsibility). Microsoft provides a range of capabilities to support resiliency and recovery. You're responsible for understanding how those capabilities work within all of the services you use, and selecting the capabilities you need to meet your business objectives and uptime goals.

This article describes how to make Functions resilient to various potential outages and problems, including transient faults, availability zone failures, and region-wide failures. It also highlights key information about the Functions service-level agreement (SLA).

[Section titled: Production deployment recommendations](https://learn.microsoft.com/en-us/azure/reliability/reliability-functions?pivots=flex-consumption#production-deployment-recommendations)

## Production deployment recommendations

The Azure Well-Architected Framework provides recommendations across reliability, security, cost, operations, and performance. To learn how these areas influence each other and contribute to a reliable Functions solution, see [Architecture best practices for Functions](https://learn.microsoft.com/en-us/azure/well-architected/service-guides/azure-functions).

[Section titled: Reliability architecture overview](https://learn.microsoft.com/en-us/azure/reliability/reliability-functions?pivots=flex-consumption#reliability-architecture-overview)

## Reliability architecture overview

When you deploy Functions, it's important to familiarize yourself with these concepts:

- **[Hosting plans](https://learn.microsoft.com/en-us/azure/azure-functions/functions-scale):** Plans represent the hosting environment for your function apps. The plan determines the available compute resources, pricing model, and scaling behavior.

- **[Storage accounts](https://learn.microsoft.com/en-us/azure/azure-functions/storage-considerations):** When you create a function app, you must specify a host storage account. The storage account manages aspects of the function app's internal operations, including function code storage, logging, and concurrency management (such as blob leases for specific trigger types).

You can also use a storage account for deployment. This storage account might be the same as your host storage account or a different storage account.



Important



Storage accounts are a critical part of your Functions reliability architecture. Configure them to meet your function app's resiliency requirements.

- **[Triggers and bindings](https://learn.microsoft.com/en-us/azure/azure-functions/functions-triggers-bindings):** Triggers and bindings let your function respond to events, receive data from other services, and write data to other services.

- **[Durable functions](https://learn.microsoft.com/en-us/azure/durable-task/durable-functions/durable-functions-overview):** Durable functions is a feature of Functions. It provides stateful functions such as long-running orchestrations and stateful entities.

When you use durable functions, you configure a [storage provider](https://learn.microsoft.com/en-us/azure/durable-task/common/durable-task-storage-providers) that stores the state. Evaluate the reliability characteristics of the state store that you choose and configure it to meet your resiliency requirements.


[Section titled: Resilience to transient faults](https://learn.microsoft.com/en-us/azure/reliability/reliability-functions?pivots=flex-consumption#resilience-to-transient-faults)

## Resilience to transient faults

Transient faults are short, intermittent failures in components. They occur frequently in a distributed environment like the cloud, and they're a normal part of operations. Transient faults correct themselves after a short period of time. It's important that your applications can handle transient faults, usually by retrying affected requests.

All cloud-hosted applications should follow the Azure transient fault handling guidance when they communicate with any cloud-hosted APIs, databases, and other components. For more information, see [Recommendations for handling transient faults](https://learn.microsoft.com/en-us/azure/well-architected/design-guides/handle-transient-faults).

Consider the following recommendations for handling transient faults in your function apps:

- **Triggers and bindings:** The Functions platform includes built-in transient fault handling for triggers and bindings. When a transient fault occurs while a supported trigger fires or a supported binding reads or writes data, the platform can automatically retry the operation. This built-in retry behavior ensures that temporary connectivity problems or service interruptions don't prevent your function from running. For more information, see [Functions error handling and retries](https://learn.microsoft.com/en-us/azure/azure-functions/functions-bindings-error-pages#retries).

This protection only covers transient faults. The platform doesn't retry persistent failures, such as a misconfigured connection string or a deleted resource.

The platform treats persistent failures and repeated transient failures as errors. Configure logging to capture information about function execution errors. For more information, see [Configure monitoring for Functions](https://learn.microsoft.com/en-us/azure/azure-functions/configure-monitoring).

- **Your function code:** In your function code, you're responsible for handling transient faults when your function calls external services. Implement retry logic, timeouts, and circuit breaker patterns as appropriate for external service calls made in your function code.

Design your functions to be idempotent where possible so that retries don't create duplicate side effects. For implementation guidance, see the [Idempotent Consumer pattern](https://learn.microsoft.com/en-us/azure/architecture/patterns/idempotent-consumer).

- **Clients:** Client applications that connect to functions synchronously, such as through an HTTP connection, should be resilient to transient faults.


[Section titled: Resilience to availability zone failures](https://learn.microsoft.com/en-us/azure/reliability/reliability-functions?pivots=flex-consumption#resilience-to-availability-zone-failures)

## Resilience to availability zone failures

[Availability zones](https://learn.microsoft.com/en-us/azure/reliability/availability-zones-overview) are physically separate groups of datacenters within an Azure region. When one zone fails, services can fail over to one of the remaining zones.

Consumption plans don't support availability zones. If zone redundancy is a requirement for your workload, consider using the Flex Consumption, Premium, or Dedicated (Azure App Service) plans instead.

Flex Consumption plans support zone-redundant deployments.

Premium plans support zone-redundant deployments.

When zone redundancy is enabled, the platform automatically spreads your plan instances across all availability zones in the selected region. If any availability zone in the region has a problem, your functions continue to run by using instances in healthy zones.

You must enable zone-redundant storage (ZRS) on the host storage account, which ensures that it's also resilient to zone outages.

![Diagram that shows a zone-redundant Functions plan that has three instances spread across three zones and a ZRS account.](https://learn.microsoft.com/en-us/azure/reliability/media/reliability-functions/zone-redundant.svg)

A Functions plan spans Availability Zones 1, 2, and 3. The plan contains three instances, one in each zone. A separate band labeled Storage Account ZRS spans all three availability zones.

The Dedicated (App Service) plan supports zone-redundant deployments. When zone redundancy is enabled, the platform automatically spreads your instances across all availability zones in the selected region. You configure zone redundancy on the plan. For more information about how Azure App Service handles zone redundancy, see [Reliability in App Service](https://learn.microsoft.com/en-us/azure/reliability/reliability-app-service).

Your plan is _nonzonal_ or _regional_ when you don't enable zone redundancy. The platform can place plan instances in any availability zone in the region or in the same zone. Plan instances aren't resilient to availability zone failures. Your plan might experience downtime during an outage in any zone in the region.

[Section titled: Requirements](https://learn.microsoft.com/en-us/azure/reliability/reliability-functions?pivots=flex-consumption#requirements)

### Requirements

- **Region support:** You can deploy zone-redundant Flex Consumption plans into a specific set of regions. Use the Azure CLI to get the current list of supported regions. For more information, see [View regions that support availability zones](https://learn.microsoft.com/en-us/azure/azure-functions/functions-zone-redundancy?pivots=flex-consumption-plan#view-regions-that-support-availability-zones).

- **Region support:** You can deploy zone-redundant Premium plans into the following regions.






| Geographic Area | Region |
| --- | --- |
| Americas | Brazil South |
| Americas | Canada Central |
| Americas | Central US |
| Americas | East US |
| Americas | East US 2 |
| Americas | South Central US |
| Americas | West US 2 |
| Americas | West US 3 |
| Europe | France Central |
| Europe | Germany West Central |
| Europe | Italy North |
| Europe | North Europe |
| Europe | Norway East |
| Europe | Sweden Central |
| Europe | Switzerland North |
| Europe | UK South |
| Europe | West Europe |
| Middle East | Israel Central |
| Middle East | Qatar Central |
| Middle East | UAE North |
| Africa | South Africa North |
| Asia Pacific | Australia East |
| Asia Pacific | Central India |
| Asia Pacific | China North 3 |
| Asia Pacific | East Asia |
| Asia Pacific | Japan East |
| Asia Pacific | Southeast Asia |

- **Operating systems:** The platform supports deploying zone-redundant Windows and Linux plans.

- **Minimum instance count:** Zone redundancy for Premium plans requires a minimum of two always-ready instances.


- **Host storage account:** You must configure your function app's default host storage account to use [ZRS](https://learn.microsoft.com/en-us/azure/storage/common/storage-redundancy#zone-redundant-storage). If you use a host storage account that you didn't configure for ZRS, your app might behave unexpectedly during a zone outage.

- **Deployment container storage account:** If you use a separate storage account for the app's deployment container, update it to be zone redundant.

[Section titled: Considerations](https://learn.microsoft.com/en-us/azure/reliability/reliability-functions?pivots=flex-consumption#considerations)

### Considerations

**Nonruntime behaviors:** Zone redundancy only guarantees continued uptime for deployed applications. An availability zone outage might affect aspects of Functions, even though the application continues to serve traffic. These behaviors include plan scaling, application creation, application configuration, and application publishing.

[Section titled: Instance distribution across zones](https://learn.microsoft.com/en-us/azure/reliability/reliability-functions?pivots=flex-consumption#instance-distribution-across-zones)

### Instance distribution across zones

When you configure Flex Consumption plan apps as zone redundant, the platform automatically spreads plan instances across multiple zones in the selected region, with different rules for always-ready versus on-demand instances:

- **Always-ready instances** are distributed across at least two zones by using round-robin distribution.

To ensure zone resiliency, the platform automatically maintains at least two always-ready instances for each [per-function scaling function or group](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#per-function-scaling), regardless of the always-ready configuration for the app. Instances that the platform creates are platform managed, billed as always-ready instances, and don't change the always-ready configuration settings.

- **On-demand instances** result from event source volumes as the app scales beyond the always-ready instance count. The platform distributes on-demand instances across availability zones on a best-effort basis. The platform prioritizes faster scale-out over even distribution across zones. The platform attempts to even out the distribution over time.


When you configure Elastic Premium function app plans as zone redundant, the platform automatically spreads plan instances across multiple zones in the selected region. Instance spreading follows these rules, even as the app scales in and out:

- The minimum function app instance count is two.

- When you specify a capacity larger than the number of zones, instances spread evenly only when the capacity is a multiple of the number of zones.

- For a capacity value greater than the number of zones multiplied by the number of instances, extra instances spread across the remaining zones.


When Functions allocates instances to a zone-redundant Premium plan, it uses [best-effort zone balancing](https://learn.microsoft.com/en-us/azure/virtual-machine-scale-sets/virtual-machine-scale-sets-zone-balancing), which the underlying Azure Virtual Machine Scale Sets provides. Azure considers a Premium plan _balanced_ when each zone has the same number of virtual machines (VMs) as the other zones in the plan, plus or minus one VM.

[Section titled: Cost](https://learn.microsoft.com/en-us/azure/reliability/reliability-functions?pivots=flex-consumption#cost)

### Cost

There's no separate charge for enabling zone redundancy. The feature itself doesn't have an extra meter, and the per-instance price for a zone-redundant plan matches the price for a single-zone plan. However, enabling zone redundancy raises the minimum number of instances your plan must run, which can increase your bill. Review the following plan-specific details before you enable zone redundancy in production.

When you enable availability zones in an app with an always-ready instance configuration of fewer than two instances for each [per-function scaling function or group](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#per-function-scaling), the platform automatically creates two instances of the [always-ready type](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#always-ready-instances) for each per-function scaling function or group. These new instances are also billed as always-ready instances.

Because zone redundancy requires at least two always-ready instances for each per-function scaling function or group, a zone-redundant Flex Consumption app doesn't scale to zero. Apps that were previously idle most of the time can see a cost increase after you enable zone redundancy, because the required instances incur the nominal always-ready baseline meter continuously (even when idle), and add the always-ready execution time meter on top while actively executing. For meter definitions and rates, see [Azure Functions pricing](https://azure.microsoft.com/pricing/details/functions/).

If you enable availability zones on a plan that has fewer than two instances, the platform enforces a minimum instance count of two for that plan, and you pay for both instances.

For full pricing details, see [Functions pricing](https://azure.microsoft.com/pricing/details/functions/).

[Section titled: Configure availability zone support](https://learn.microsoft.com/en-us/azure/reliability/reliability-functions?pivots=flex-consumption#configure-availability-zone-support)

### Configure availability zone support

- **Create a new zone-redundant Functions plan.** You can enable zone redundancy when you create a new plan. For more information, see [Create a zone-redundant function app](https://learn.microsoft.com/en-us/azure/azure-functions/functions-zone-redundancy?pivots=flex-consumption-plan#create-a-zone-redundant-function-app).

- **Enable zone redundancy on an existing plan.** You can turn availability zones on or off for existing Elastic Premium plans. Elastic Premium plans have specific capacity behavior that differs from Dedicated (App Service) plans and requires extra configuration steps. For detailed steps, see [Enable zone redundancy on an existing plan](https://learn.microsoft.com/en-us/azure/azure-functions/functions-zone-redundancy?pivots=premium-plan#enable-zone-redundancy-on-an-existing-plan).


- **Create a new zone-redundant Functions plan.** You can enable zone redundancy when you create a new plan. For more information, see [Create a zone-redundant function app](https://learn.microsoft.com/en-us/azure/azure-functions/functions-zone-redundancy?pivots=premium-plan#create-a-zone-redundant-function-app).

- **Enable zone redundancy on an existing plan.** For Premium plans, you can enable zone redundancy only during plan creation. You can't convert an existing Premium plan to be zone redundant. Instead, migrate your app by creating a side-by-side deployment on a new Premium plan app. For more information, see [Enable zone redundancy on an existing plan](https://learn.microsoft.com/en-us/azure/azure-functions/functions-zone-redundancy?pivots=premium-plan#enable-zone-redundancy-on-an-existing-plan).


[Section titled: Capacity planning and management](https://learn.microsoft.com/en-us/azure/reliability/reliability-functions?pivots=flex-consumption#capacity-planning-and-management)

### Capacity planning and management

Zone-redundant function apps continue to run even when zones in the region experience an outage.

During a zone outage, Functions detects lost instances and automatically tries to locate or create replacement instances in the healthy zones. The platform performs this process on a best-effort basis and doesn't guarantee success. If your workload requires a specific number of instances to maintain your expected service level, consider _overprovisioning_ the number of always-ready instances. Overprovisioning lets the solution tolerate capacity loss and continue to function without reduced performance. For more information, see [Manage capacity by overprovisioning](https://learn.microsoft.com/en-us/azure/reliability/concept-redundancy-replication-backup#manage-capacity-with-over-provisioning).

[Section titled: Behavior when all zones are healthy](https://learn.microsoft.com/en-us/azure/reliability/reliability-functions?pivots=flex-consumption#behavior-when-all-zones-are-healthy)

### Behavior when all zones are healthy

This section describes what to expect when a plan is zone redundant, the host storage account uses ZRS, and all availability zones are operational.

- **Cross-zone operation:** When you configure zone redundancy on Functions, requests automatically spread across the instances in each availability zone. A request might go to any instance in any availability zone.

- **Cross-zone data replication:** Functions is a stateless compute service, so there's no data to replicate between zones. The platform automatically replicates configuration across zones.

If your host storage account uses ZRS, Azure Storage synchronously replicates its data across multiple availability zones.

For durable functions, review your storage provider to learn how it replicates data across zones.


[Section titled: Behavior during a zone failure](https://learn.microsoft.com/en-us/azure/reliability/reliability-functions?pivots=flex-consumption#behavior-during-a-zone-failure)

### Behavior during a zone failure

This section describes what to expect when a plan is zone redundant, the host storage account uses ZRS, and there's an availability zone outage.

- **Detection and response:** The Functions platform is responsible for detecting a failure in an availability zone. You don't need to initiate a zone failover.

- **Notification**: Microsoft doesn't automatically notify you when a zone is down. However, you can use [Azure Resource Health](https://learn.microsoft.com/en-us/azure/service-health/resource-health-overview) to monitor the health of an individual resource, and you can set up [Resource Health alerts](https://learn.microsoft.com/en-us/azure/service-health/resource-health-alert-arm-template-guide) to notify you of problems. You can also use [Azure Service Health](https://learn.microsoft.com/en-us/azure/service-health/overview) to understand the overall health of the service, including any zone failures, and you can set up [Service Health alerts](https://learn.microsoft.com/en-us/azure/service-health/alerts-activity-log-service-notifications-portal) to notify you of problems.

- **Active requests:** When an availability zone is unavailable, in-progress requests that connect to an instance in the faulty availability zone terminate and must be retried. Ensure that your applications are prepared by following the [transient fault handling guidance](https://learn.microsoft.com/en-us/azure/reliability/reliability-functions?pivots=flex-consumption#resilience-to-transient-faults).

- **Expected data loss:** Zone failures aren't expected to cause data loss because Functions is a stateless service.

If your host storage account uses ZRS, Storage ensures no data loss from a zone failure.

For durable functions, review your storage provider to learn whether data loss is possible during a zone failure.

- **Expected downtime:** During zone outages, connections might experience brief interruptions that typically last a few seconds as traffic is redistributed. Ensure that your applications are prepared by following the [transient fault handling guidance](https://learn.microsoft.com/en-us/azure/reliability/reliability-functions?pivots=flex-consumption#resilience-to-transient-faults).

- **Traffic rerouting:** Functions detects the lost instances from that zone and attempts to find new replacement instances. After Functions finds replacements, it distributes traffic across the new instances as needed.



Important



Azure doesn't guarantee that requests for more instances succeed in a zone-down scenario. The platform attempts to backfill lost instances on a best-effort basis. If you need guaranteed capacity during an availability zone failure, create and configure your plans to account for zone loss by overprovisioning the capacity.

- **Nonruntime behaviors:** Applications in a zone-redundant function app plan continue to run and serve traffic even if an availability zone experiences an outage. However, nonruntime behaviors might be affected during an availability zone outage. These behaviors include function app scaling, application creation, application configuration, and application publishing.


[Section titled: Zone recovery](https://learn.microsoft.com/en-us/azure/reliability/reliability-functions?pivots=flex-consumption#zone-recovery)

### Zone recovery

When the availability zone recovers, Functions automatically restores instances in the availability zone, removes temporary instances created in the other availability zones, and reroutes traffic between your instances as normal.

[Section titled: Test for zone failures](https://learn.microsoft.com/en-us/azure/reliability/reliability-functions?pivots=flex-consumption#test-for-zone-failures)

### Test for zone failures

The Functions platform manages traffic routing, failover, and zone recovery for zone-redundant resources. You don't need to initiate anything. Azure fully manages this feature, so you don't need to validate availability zone failure processes.

[Section titled: Resilience to region-wide failures](https://learn.microsoft.com/en-us/azure/reliability/reliability-functions?pivots=flex-consumption#resilience-to-region-wide-failures)

## Resilience to region-wide failures

Functions is a single-region service. If the region becomes unavailable, your Functions resource is also unavailable.

[Section titled: Custom multiregion solutions for resiliency](https://learn.microsoft.com/en-us/azure/reliability/reliability-functions?pivots=flex-consumption#custom-multiregion-solutions-for-resiliency)

### Custom multiregion solutions for resiliency

To avoid interruptions to your service during region-wide outages, you can redundantly deploy the same functions to function apps in multiple regions.

You're responsible for:

- Deploying function apps to multiple regions.

- Managing traffic distribution between regions.

- Implementing failover mechanisms.

- Ensuring data consistency across regions (if applicable).

- Monitoring and managing cross-region deployments.


When you run the same function code in multiple regions, consider the _active-active_ and _active-passive_ patterns. The following sections introduce these patterns but don't provide detailed guidance or configuration steps.

[Section titled: Active-active pattern for HTTP trigger functions](https://learn.microsoft.com/en-us/azure/reliability/reliability-functions?pivots=flex-consumption#active-active-pattern-for-http-trigger-functions)

#### Active-active pattern for HTTP trigger functions

In an active-active pattern, functions in both regions actively run and process events, either in a duplicate manner or in rotation. Use an active-active pattern in combination with [Azure Front Door](https://learn.microsoft.com/en-us/azure/frontdoor/front-door-overview) for your critical HTTP-triggered functions, which can route and round-robin HTTP requests between functions that run in multiple regions. Azure Front Door can also periodically check the health of each endpoint. If a function in one region stops responding to health checks, Azure Front Door removes it from rotation and only forwards traffic to the remaining healthy functions.

![Diagram that shows an example active-active architecture. Azure Front Door routes between Functions apps in different regions that each have their own database.](https://learn.microsoft.com/en-us/azure/reliability/media/reliability-functions/active-active.svg)

The diagram shows Azure Front Door at the top. Two regions appear below: the primary region on the left and the secondary region on the right. Each region contains a Functions app and a database. Arrows point from Azure Front Door to both function apps. An arrow points from each function app to its respective database.

[Section titled: Active-passive pattern for non-HTTP trigger functions](https://learn.microsoft.com/en-us/azure/reliability/reliability-functions?pivots=flex-consumption#active-passive-pattern-for-non-http-trigger-functions)

#### Active-passive pattern for non-HTTP trigger functions

For event-driven, non-HTTP-triggered functions (such as Azure Service Bus and Azure Event Hubs triggers), use an active-passive pattern. In an active-passive pattern, function instances run in the region that receives events, while the instances in the secondary region remain idle. This pattern ensures that only one function processes each message, which helps maintain data consistency. It also provides a way to fail over to the secondary region during a disaster such as a region outage.

Consider function app failover together with the failover behaviors of other services that you use, such as:

- [Service Bus geo-replication and geo-disaster recovery](https://learn.microsoft.com/en-us/azure/reliability/reliability-service-bus#resilience-to-region-wide-failures)
- [Event Hubs geo-replication and geo-disaster recovery](https://learn.microsoft.com/en-us/azure/reliability/reliability-event-hubs#resilience-to-region-wide-failures)

Consider an example topology that uses an Event Hubs trigger, where your Event Hubs namespace is configured for geo-disaster recovery. In this case, the active-passive pattern requires the following components:

- Event Hubs namespaces deployed to both a primary and secondary region.

- [Geo-disaster recovery enabled](https://learn.microsoft.com/en-us/azure/service-bus-messaging/service-bus-geo-dr) to pair the primary and secondary event hubs. This configuration also creates an _alias_ that you can use to connect to the Event Hubs namespace and switch the alias from the primary to the secondary without changes to the connection info.

- Function apps deployed to both the primary and secondary region. The app in the secondary region remains idle because it doesn't receive messages.

- Each function app's triggers use the _direct_ (nonalias) connection string for its respective Event Hubs namespace.

- Publishers to the Event Hubs namespace publish to the alias connection string.


![Diagram that shows an example active-passive architecture. Event Hubs geo-disaster recovery spans multiple regions and separate function apps and databases in each region.](https://learn.microsoft.com/en-us/azure/reliability/media/reliability-functions/active-passive.svg)

The diagram shows a primary region on the left and a secondary region on the right. The primary region contains an active Event Hubs namespace, a function app, and a database. The secondary region contains a passive Event Hubs namespace, a function app, and a database. An arrow points from the alias to Event Hubs geo-disaster recovery, which connects the primary and secondary Event Hubs namespaces. Arrows point from each event hub to its respective function app. An arrow points from each function app to its respective database.

Before failover, publishers that send events to the shared alias route traffic to the primary event hub. The primary function app listens exclusively to the primary event hub. The secondary function app remains passive and idle.

When failover starts, publishers that send events to the shared alias are routed to the secondary event hub. The secondary function app becomes active and triggers automatically. The event hub can drive the entire failover process, and each function app runs only when its corresponding event hub is active.

[Section titled: Durable functions](https://learn.microsoft.com/en-us/azure/reliability/reliability-functions?pivots=flex-consumption#durable-functions)

#### Durable functions

For multiregion disaster recovery for durable functions, see [Disaster recovery and geo-distribution in Azure durable functions](https://learn.microsoft.com/en-us/azure/durable-task/durable-functions/durable-functions-disaster-recovery-geo-distribution).

[Section titled: Resilience to service maintenance](https://learn.microsoft.com/en-us/azure/reliability/reliability-functions?pivots=flex-consumption#resilience-to-service-maintenance)

## Resilience to service maintenance

Functions performs regular service upgrades and other maintenance tasks.

- **Transient fault resilience:** During service maintenance, the instances that run your function app might restart or experience temporary interruptions. Ensure that client applications that interact with your function app are [resilient to transient faults](https://learn.microsoft.com/en-us/azure/reliability/reliability-functions?pivots=flex-consumption#resilience-to-transient-faults).

- **Enable zone redundancy:** When you enable zone redundancy on your plan, you also improve resiliency during platform updates. Deploying multiple instances in your plan and enabling zone redundancy for your plan add an extra layer of resiliency if an instance or a zone becomes unhealthy during an upgrade.

- **Extra temporary instances:** To maintain your expected capacity during an upgrade, the platform automatically adds extra instances of the plan during the upgrade process.

- **Enable zone redundancy:** When you enable zone redundancy on your plan, you also improve resiliency during platform updates. _Update domains_ consist of collections of VMs that go offline during an update, and they map to availability zones. Deploying multiple instances in your plan and enabling zone redundancy for your plan adds an extra layer of resiliency if an instance or a zone becomes unhealthy during an upgrade.


- **App Service Environment:** If you host your function app on an App Service Environment, you can customize the upgrade cycle. If you must validate the effect of upgrades on your workload, enable manual upgrades. Use this approach to validate and test a nonproduction instance before you apply the upgrades to your production instance.

For more information about maintenance preferences, see [Upgrade preferences for App Service Environment planned maintenance](https://learn.microsoft.com/en-us/azure/app-service/environment/how-to-upgrade-preference).


[Section titled: Resilience to application deployments](https://learn.microsoft.com/en-us/azure/reliability/reliability-functions?pivots=flex-consumption#resilience-to-application-deployments)

## Resilience to application deployments

Application deployments introduce the risk of problems in a production environment. Be ready to roll back an update if it causes problems. Control how updates roll out to reduce disruption from application restarts.

Flex Consumption plans support [site update strategies](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-site-updates), which provide multiple ways to deploy your app updates. These strategies include rolling updates for zero-downtime deployments.

Functions [deployment slots](https://learn.microsoft.com/en-us/azure/azure-functions/functions-deployment-slots) enable zero-downtime deployments of your function apps. Use deployment slots to minimize the effect of deployments and configuration changes for your users. Deployment slots also reduce the likelihood that your application restarts. Application restarts cause transient faults.

[Section titled: Service-level agreement](https://learn.microsoft.com/en-us/azure/reliability/reliability-functions?pivots=flex-consumption#service-level-agreement)

## Service-level agreement

The service-level agreement (SLA) for Azure services describes the expected availability of each service and the conditions that your solution must meet to achieve that availability expectation. For more information, see [SLAs for online services](https://aka.ms/CSLA).

Functions provides distinct availability SLAs for the Consumption plan and for other plan types.

[Section titled: Related content](https://learn.microsoft.com/en-us/azure/reliability/reliability-functions?pivots=flex-consumption#related-content)

## Related content

- [Disaster recovery and geo-distribution in Azure durable functions](https://learn.microsoft.com/en-us/azure/durable-task/durable-functions/durable-functions-disaster-recovery-geo-distribution)
- [Create Azure Front Door](https://learn.microsoft.com/en-us/azure/frontdoor/create-front-door-portal)
- [Event Hubs failover considerations](https://learn.microsoft.com/en-us/azure/event-hubs/event-hubs-geo-dr#failover-considerations)
- [Architecture strategies for how to use availability zones and regions](https://learn.microsoft.com/en-us/azure/well-architected/design-guides/regions-availability-zones)
- [Reliability in Azure](https://learn.microsoft.com/en-us/azure/reliability/overview)

**Note:** The author created this article with assistance from AI. [Learn more](https://learn.microsoft.com/principles-for-ai-generated-content)

Reading mode disabled

* * *

## Feedback

* * *

## Additional resources

Training

Learning path

[DevOps foundations for the transition to agentic DevOps - Training](https://learn.microsoft.com/en-us/training/paths/az-401-devops-foundations-prerequisites/?source=recommendations)

Draft prerequisite inventory of existing modules, copied without content changes.

* * *

- Last updated on 06/12/2026
