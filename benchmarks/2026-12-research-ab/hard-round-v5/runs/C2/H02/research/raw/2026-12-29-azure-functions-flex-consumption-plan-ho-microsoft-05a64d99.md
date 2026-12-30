---
url: https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan?WT.mc_id=AZ-MVP-5004665
retrieved: 2026-12-29
command: firecrawl scrape https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan?WT.mc_id=AZ-MVP-5004665 --only-main-content --max-age 0 --format markdown,rawHtml --json
statusCode: 200
transport: firecrawl-cli
completeness: full
title: Azure Functions Flex Consumption plan hosting | Microsoft Learn
---
* * *

Note

Access to this page requires authorization. You can try [signing in](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan?WT.mc_id=AZ-MVP-5004665#) or changing directories.


Access to this page requires authorization. You can try changing directories.


# Azure Functions Flex Consumption plan hosting

Flex Consumption is a Linux-based Azure Functions hosting plan that builds on the Consumption _pay for what you use_ serverless billing model. It gives you more flexibility and customizability by introducing private networking, instance memory size selection, and fast or large scale-out features while still using a _serverless_ model. Flex Consumption is the recommended serverless hosting plan for Azure Functions.

You can review end-to-end samples that feature the Flex Consumption plan in the [Flex Consumption plan samples repository](https://github.com/Azure-Samples/azure-functions-flex-consumption-samples).

[Section titled: Benefits](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan?WT.mc_id=AZ-MVP-5004665#benefits)

## Benefits

The Flex Consumption plan builds on the strengths of the serverless Consumption plan, which include dynamic scaling and execution-based billing. By using Flex Consumption, you also get these extra features:

- **Reduced cold start times**: Enable [always-ready instances](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan?WT.mc_id=AZ-MVP-5004665#always-ready-instances) to achieve faster cold start times compared to the Consumption plan.
- **Virtual network support**: [Virtual network integration](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan?WT.mc_id=AZ-MVP-5004665#virtual-network-integration) enables your serverless app to run in a virtual network.
- **TLS/SSL certificates and end-to-end TLS encryption**: Use [site-scoped certificates](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to#configure-site-scoped-certificates) for custom domains and certificate-based application scenarios, and encrypt traffic between the platform front ends and the workers that run your functions. For more information, see [Configure end-to-end TLS encryption](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to#configure-end-to-end-tls-encryption).
- **Per-function scaling**: Each function in your app [scales independently based on its workload](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan?WT.mc_id=AZ-MVP-5004665#per-function-scaling), potentially resulting in more efficient resource allocation.
- **Improved concurrency handling**: Better handling of concurrent executions with configurable concurrency settings per function.
- **Flexible memory configuration**: Flex Consumption offers multiple [instance sizes](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan?WT.mc_id=AZ-MVP-5004665#instance-sizes) size options, so you can optimize for your specific workload requirements.
- **Azure Files storage mounts**: [Mount Azure Files shares](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan?WT.mc_id=AZ-MVP-5004665#mount-file-shares) directly to your function app so your code can access large binaries, ML models, and shared data without packaging them in your deployment.
- **OS-level dependencies through containers**: During preview, use a [customer-provided container image](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-os-level-dependencies) when your app requires native libraries, command-line tools, fonts, drivers, or other OS-level dependencies.

This table helps you directly compare the features of Flex Consumption with the Consumption hosting plan:

| Feature | Flex Consumption | Consumption |
| --- | --- | --- |
| Scale to zero | ✅ Yes | ✅ Yes |
| Scale behavior | [Event driven](https://learn.microsoft.com/en-us/azure/azure-functions/event-driven-scaling) (fast) | [Event driven](https://learn.microsoft.com/en-us/azure/azure-functions/event-driven-scaling) |
| Virtual networks | ✅ Supported | ❌ Not supported |
| Dedicated compute (mitigate cold starts) | ✅ Always ready instances (optional) | ❌ None |
| Billing | Execution-time + always-ready instances | Execution-time only |
| Scale-out instances (max) | 1,000 | 200 |
| Azure Files storage mounts | ✅ Supported | ❌ Not supported |
| Windows support | ❌ Linux only | ✅ Yes |

For a complete comparison of the Flex Consumption plan against the Consumption plan and all other plan and hosting types, see [function scale and hosting options](https://learn.microsoft.com/en-us/azure/azure-functions/functions-scale).

Tip

If you're migrating from the Linux Consumption plan, see [Migrate Consumption plan apps to the Flex Consumption plan](https://learn.microsoft.com/en-us/azure/azure-functions/migration/migrate-plan-consumption-to-flex?pivots=platform-linux) for step-by-step migration instructions and important differences between the plans.

[Section titled: Virtual network integration](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan?WT.mc_id=AZ-MVP-5004665#virtual-network-integration)

## Virtual network integration

Flex Consumption expands on the traditional benefits of the Consumption plan by adding support for [virtual network integration](https://learn.microsoft.com/en-us/azure/azure-functions/functions-networking-options#virtual-network-integration). When your apps run in a Flex Consumption plan, they can connect to other Azure services secured inside a virtual network. You still take advantage of serverless billing and scale, together with the scale and throughput benefits of the Flex Consumption plan. For more information, see [Configure virtual network integration](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to#configure-virtual-network-integration).

[Section titled: Instance sizes](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan?WT.mc_id=AZ-MVP-5004665#instance-sizes)

## Instance sizes

When you create your function app in a Flex Consumption plan, you can select the memory size of the instances on which your app runs. See [Billing](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan?WT.mc_id=AZ-MVP-5004665#billing) to learn how instance memory sizes affect the costs of your function app.

Currently, Flex Consumption offers these instance size options:

| Instance Memory (MB) | CPU Cores |
| --- | --- |
| 512 | 0.25 |
| 2048 | 1 |
| 4096 | 2 |

Note

The CPU core values shown are typical allocations for instances with the specified memory size. However, initial instances might have slightly different core allocations to improve performance. Each Flex Consumption instance also includes an extra 272 MB of memory allocated by the platform as a buffer for system and host processes. This extra memory doesn't affect billing. You pay for the configured instance memory size shown in the preceding table.

When deciding which instance memory size to use with your apps, consider the following factors:

- Use the 2,048-MB instance memory size as the default for most scenarios. Use the 512-MB and 4,096-MB instance memory sizes for scenarios that best suit your application's concurrency or processing power requirements. For more information, see [Configure instance memory](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to#configure-instance-memory).
- You can change the instance memory size at any time. For more information, see [Configure instance memory](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to#configure-instance-memory).
- Your function code and the Functions host share instance resources.
- The larger the instance memory size, the more each instance can handle concurrent executions or more intensive CPU or memory workloads. Specific scale decisions are workload-specific.
- The default concurrency of HTTP triggers depends on the instance memory size. For more information, see [HTTP trigger concurrency](https://learn.microsoft.com/en-us/azure/azure-functions/functions-concurrency#http-trigger-concurrency).
- Available CPUs and network bandwidth are proportional to a specific instance size.

[Section titled: Per-function scaling](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan?WT.mc_id=AZ-MVP-5004665#per-function-scaling)

## Per-function scaling

[Concurrency](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan?WT.mc_id=AZ-MVP-5004665#concurrency) is a key factor that determines how Flex Consumption function apps scale. To improve the scale performance of apps with various trigger types, the Flex Consumption plan provides a more deterministic way of scaling your app on a per-function basis.

This _per-function scaling_ behavior is part of the hosting platform, so you don't need to configure your app or change the code. For more information, see [Per-function scaling](https://learn.microsoft.com/en-us/azure/azure-functions/event-driven-scaling#per-function-scaling) in the Event-driven scaling article.

In per-function scaling, the platform makes decisions for certain function triggers based on group aggregations. This table shows the defined set of function scale groups:

| Scale groups | Triggers in group | Settings value |
| --- | --- | --- |
| HTTP triggers | [HTTP trigger](https://learn.microsoft.com/en-us/azure/azure-functions/functions-bindings-http-webhook-trigger)<br>[SignalR trigger](https://learn.microsoft.com/en-us/azure/azure-functions/functions-bindings-signalr-service-trigger) | `http` |
| Blob storage triggers<br>(Event Grid-based) | [Blob storage trigger](https://learn.microsoft.com/en-us/azure/azure-functions/functions-bindings-storage-blob-trigger) | `blob` |
| Durable Functions | [Orchestration trigger](https://learn.microsoft.com/en-us/azure/durable-task/durable-functions/durable-functions-bindings#orchestration-trigger)<br>[Activity trigger](https://learn.microsoft.com/en-us/azure/durable-task/durable-functions/durable-functions-bindings#activity-trigger)<br>[Entity trigger](https://learn.microsoft.com/en-us/azure/durable-task/durable-functions/durable-functions-bindings#entity-trigger) | `durable` |

The platform scales all other functions in the app individually in their own set of instances. The platform references these instances by using the convention `function:<NAMED_FUNCTION>`.

[Section titled: Always ready instances](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan?WT.mc_id=AZ-MVP-5004665#always-ready-instances)

## Always ready instances

Flex Consumption includes an _always ready_ feature that you can use to choose instances that are always running and assigned to each of your per-function scale groups or functions. Always ready is a great option for scenarios where you need to have a minimum number of instances always ready to handle requests. For example, it reduces your application's cold start latency. The default is 0 (zero).

For example, if you set always ready to 2 for your HTTP group of functions, the platform keeps two instances always running for those functions. Those instances process your function executions first. Depending on concurrency settings, the platform scales beyond those two instances by using on-demand instances.

You can configure no fewer than two always-ready instances per function or function group while [zone redundancy is enabled](https://learn.microsoft.com/en-us/azure/reliability/reliability-functions?pivots=flex-consumption-plan#availability-zone-support).

Always ready instances are separate from on-demand instances: the [maximum instance count](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan?WT.mc_id=AZ-MVP-5004665#maximum-instance-count-the-ceiling) limits only on-demand instances and doesn't apply to always ready instances.

To learn how to configure always ready instances, see [Set always ready instance counts](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to#set-always-ready-instance-counts).

[Section titled: Concurrency](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan?WT.mc_id=AZ-MVP-5004665#concurrency)

## Concurrency

Concurrency refers to the number of parallel executions of a function on an instance of your app. You can set a maximum number of concurrent executions that each instance handles at any given time. Concurrency directly affects how your app scales. At lower concurrency levels, you need more instances to handle the event-driven demand for a function. While you can control and fine-tune the concurrency, the platform provides defaults that work for most cases.

To learn how to set concurrency limits for HTTP trigger functions, see [Set HTTP concurrency limits](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to#set-http-concurrency-limits). To learn how to set concurrency limits for non-HTTP trigger functions, see [Target Base Scaling](https://learn.microsoft.com/en-us/azure/azure-functions/functions-target-based-scaling).

[Section titled: Scale-out rate](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan?WT.mc_id=AZ-MVP-5004665#scale-out-rate)

## Scale-out rate

The number of desired instances for the app is constantly evaluated and defined by the [concurrency](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan?WT.mc_id=AZ-MVP-5004665#concurrency) per instance setting.

As event demand increases, the Flex Consumption platform scales your app out automatically. The platform constantly evaluates how many instances your app needs—the _desired instance count_—from the volume of incoming events and your [per-instance concurrency](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan?WT.mc_id=AZ-MVP-5004665#concurrency) setting, which controls how many events each instance processes at once. Raising concurrency lets each instance do more work, so your app needs fewer instances to handle the same load.

Two _separate_ platform limits then shape how your app reaches that desired count, and it helps to think of them independently:

- The **scale-out rate** governs _how fast_ new instances are added.
- The **maximum instance count** governs _how many_ instances your app can reach.

You don't configure the scale-out rate—the platform manages it for you. You do configure the [maximum instance count](https://learn.microsoft.com/en-us/azure/azure-functions/event-driven-scaling#limit-scale-out) and [per-instance concurrency](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan?WT.mc_id=AZ-MVP-5004665#concurrency). Understanding these helps you design workloads that scale smoothly and predictably.

[Section titled: How the scale curve works](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan?WT.mc_id=AZ-MVP-5004665#how-the-scale-curve-works)

### How the scale curve works

Rather than adding every requested instance at once, the platform adds new instances in short, repeated bursts and decides how many an app may add during each brief interval. The size of that per-interval allowance follows a _scale curve_ that depends on how many instances the app is already running:

- When an app is running **only a few instances**, the allowance is at its largest, so a small app scales up very quickly and can add many instances per minute.
- As an app grows to run **more and more instances**, the platform grants each additional batch more gradually. This deceleration keeps very large scale-outs stable and keeps a single app from destabilizing the region it shares with other apps.

The scale curve applies to on-demand instances only. The exact shape and rate are managed by the platform and can change over time, so don't design against specific per-interval numbers—design for the _pattern_: fast at first, then progressively more measured at very high instance counts.

[Always ready instances](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan?WT.mc_id=AZ-MVP-5004665#always-ready-instances) aren't subject to this on-demand scale-out rate. If you need capacity ahead of a predictable burst, configure always ready instances so that capacity is already in place before the load arrives.

[Section titled: Maximum instance count (the ceiling)](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan?WT.mc_id=AZ-MVP-5004665#maximum-instance-count-the-ceiling)

### Maximum instance count (the ceiling)

Regardless of the rate, your app never scales beyond its [maximum instance count](https://learn.microsoft.com/en-us/azure/azure-functions/event-driven-scaling#limit-scale-out). When an app reaches that ceiling, the platform stops adding on-demand instances no matter how much demand remains, until running instances free up. The maximum instance count limits on-demand instances only. [Always ready instances](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan?WT.mc_id=AZ-MVP-5004665#always-ready-instances) don't count toward this ceiling, so your app can run its always ready instances in addition to the maximum number of on-demand instances.

You configure the maximum instance count on the app, but the platform applies it to each independently-scaling function group rather than to the app's combined instances. A _function group_ is a set of functions that scale together on the same instances, as described in [per-function scaling](https://learn.microsoft.com/en-us/azure/azure-functions/event-driven-scaling#per-function-scaling). Many apps scale as a single group, so the ceiling behaves like one per-app limit. An app that scales some functions on their own instances has more than one function group, and the maximum instance count applies to each group.

A high maximum instance count doesn't guarantee your app reaches it: the [regional subscription memory quota](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan?WT.mc_id=AZ-MVP-5004665#regional-subscription-memory-quotas) can cap total scale-out for all apps in a region below the sum of their configured maximums. If your app needs to scale to a large instance count, confirm the subscription quota is high enough and [request an increase](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan?WT.mc_id=AZ-MVP-5004665#regional-subscription-memory-quotas) if needed.

[Section titled: Throttling responses](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan?WT.mc_id=AZ-MVP-5004665#throttling-responses)

### Throttling responses

At any moment, the platform grants the smallest allowance across all of these limits - the scale curve, the maximum instance count, and the regional memory quota. When one of these limits temporarily holds scale-out back, the platform throttles individual scale-out requests briefly. A throttled scale-out is a transient, expected part of high-rate scaling: the platform keeps retrying automatically and your app continues to scale toward demand. You don't need to take any action for an occasional throttle.

[Section titled: Design for smooth scaling at high rates](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan?WT.mc_id=AZ-MVP-5004665#design-for-smooth-scaling-at-high-rates)

### Design for smooth scaling at high rates

- Use [always ready instances](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan?WT.mc_id=AZ-MVP-5004665#always-ready-instances) to pre-provision capacity for known bursts and to reduce cold starts, since they bypass the on-demand scale-out rate.
- Right-size [concurrency](https://learn.microsoft.com/en-us/azure/azure-functions/functions-concurrency#concurrency-in-azure-functions) so each instance does more work, which reduces the number of instances you need for a given load.
- Set a [maximum instance count](https://learn.microsoft.com/en-us/azure/azure-functions/event-driven-scaling#limit-scale-out) high enough for your peak, and confirm your [subscription memory quota](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan?WT.mc_id=AZ-MVP-5004665#regional-subscription-memory-quotas) can support that target.

[Section titled: Mount file shares](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan?WT.mc_id=AZ-MVP-5004665#mount-file-shares)

## Mount file shares

Flex Consumption lets you mount Azure Files shares as local directories in your function app. Mounting is useful when you need to:

- **Keep large binaries out of your deployment**: Mount executables like ffmpeg instead of packaging them, so you keep deployments small and cold starts fast.
- **Share reference data across instances**: All instances read ML models, lookup tables, or corpus data from the same share without per-request downloads.
- **Share files between apps**: A producer app writes and a consumer app reads from the same mount.

Server Message Block (SMB) and Network File System (NFS) Azure Files shares are supported, as are read-only Azure Blobs containers. SMB mounts authenticate by using a storage account access key. For more information, see [Choose a file access strategy](https://learn.microsoft.com/en-us/azure/azure-functions/concept-file-access-options).

To learn how to configure storage mounts, see [Mount file shares](https://learn.microsoft.com/en-us/azure/azure-functions/storage-considerations#mount-file-shares).

[Section titled: Deployment](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan?WT.mc_id=AZ-MVP-5004665#deployment)

## Deployment

Flex Consumption supports two deployment paths:

- **Code package**: Build and zip your project code into an application package, and then deploy it to a blob storage container. On startup, your app gets the package and runs your function code from this package. By default, the same storage account used to store internal host metadata (`AzureWebJobsStorage`) also serves as the deployment container. However, you can use an alternative storage account or choose your preferred authentication method by [configuring your app's deployment settings](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to#configure-deployment-settings).
- **Container image (preview)**: Build a customer-provided image that contains your app, one supported language worker, application dependencies, and required OS-level dependencies. Push the image to a container registry, and then configure the app to use it. Azure supplies and operates the Functions host outside your image. For more information, see [Use OS-level dependencies via containers with Azure Functions Flex Consumption](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-os-level-dependencies).

Tip

For code-package deployments, the Azure portal provides a **Flex Consumption Deployment** diagnostic tool. Open your Flex Consumption app, select **Diagnose and solve problems**, and search for `Flex Consumption Deployment`. This tool displays detailed information about your deployments, including deployment history, package status, and troubleshooting recommendations.

[Section titled: Deployment validation for code-package apps](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan?WT.mc_id=AZ-MVP-5004665#deployment-validation-for-code-package-apps)

### Deployment validation for code-package apps

To validate a new package, Azure starts your app with that package on a temporary instance, verifies that the Functions host is ready, and syncs your triggers. When validation succeeds, Azure marks the package active and updates the instances serving your app.

Successful validation confirms that:

- Azure can retrieve and load the new deployment package on an instance.
- The Functions host starts with the new package and reports that it's ready, so your app isn't failing at startup.
- Azure can get your function and trigger information from the new package and sync your triggers.

Validation doesn't run your functions, process trigger events, or test calls to downstream services. Configuration or connectivity problems that prevent the host startup can cause validation to fail.

If validation fails, is skipped, or times out, Azure falls back to the previous deployment process, which can still deploy the package. A successful deployment doesn't necessarily mean validation passed or that the package is valid. You might see messages about validation or fallback in Application Insights. If your functions don't run as expected, use the **Flex Consumption Deployment** diagnostic tool to investigate.

[Section titled: Zero-downtime deployments for code-package apps](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan?WT.mc_id=AZ-MVP-5004665#zero-downtime-deployments-for-code-package-apps)

### Zero-downtime deployments for code-package apps

Note

Zero-downtime deployments for code-package apps by using rolling updates are currently in public preview.

For Flex Consumption apps that use code-package deployment, rolling updates provide zero-downtime deployments through the [site update strategy](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-site-updates). This strategy lets you apply code-package deployments and configuration changes gradually across instances without interrupting function execution.

This subsection doesn't apply to container-image updates. For container-image rollout and rollback behavior, see [Update and roll back an image](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-os-level-dependencies#update-and-roll-back-an-image).

Other hosting plans use deployment slots to minimize downtime during deployments. For deployment options across all hosting plans, see [optimize deployments](https://learn.microsoft.com/en-us/azure/azure-functions/functions-best-practices#optimize-deployments).

[Section titled: Billing](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan?WT.mc_id=AZ-MVP-5004665#billing)

## Billing

There are two modes by which your costs are determined when running your apps in the Flex Consumption plan. Each mode is determined on a per-instance basis.

| Billing mode | Description |
| --- | --- |
| **On Demand** | When running in _on demand_ mode, you are billed only for the amount of time your function code is executing on your available instances. In on demand mode, no minimum instance count is required. You're billed for:<br>• The total amount of memory provisioned while each on demand instance is _actively_ executing functions (in GB-seconds), minus a free grant of GB-s per month.<br>• The total number of executions, minus a free grant (number) of executions per month. |
| **Always ready** | You can configure one or more instances, assigned to specific trigger types (HTTP/Durable/Blob) and individual functions, that are always available to handle requests. When you have any always ready instances enabled, you're billed for:<br>• The total amount of memory provisioned across all of your always ready instances, known as the _baseline_ (in GB-seconds).<br>• The total amount of memory provisioned during the time each always ready instance is _actively_ executing functions (in GB-seconds).<br>• The total number of executions.<br>In always ready billing, there are no free grants. |

For the most up-to-date information on execution pricing, always ready baseline costs, and free grants for on demand executions, see the [Azure Functions pricing page](https://azure.microsoft.com/pricing/details/functions/#pricing).

The minimum billable execution period for both execution modes is 1,000 ms. After that point, the billing rounds up to the nearest 100 ms. You can find details on the Flex Consumption plan billing meters in the [Monitoring reference](https://learn.microsoft.com/en-us/azure/azure-functions/monitor-functions-reference?tab=flex-consumption-plan#metrics).

For details about how costs are calculated when you run in a Flex Consumption plan, including examples, see [Consumption-based costs](https://learn.microsoft.com/en-us/azure/azure-functions/functions-consumption-costs?tabs=flex-consumption-plan#consumption-based-costs) and [Viewing cost-related data](https://learn.microsoft.com/en-us/azure/azure-functions/functions-consumption-costs?tabs=flex-consumption-plan#viewing-and-estimating-costs-from-metrics).

[Section titled: Supported language stack versions](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan?WT.mc_id=AZ-MVP-5004665#supported-language-stack-versions)

## Supported language stack versions

This table shows the language stack versions that are currently supported for Flex Consumption apps:

| Language stack | Required version |
| --- | --- |
| C# (isolated worker model)1 | .NET 8, .NET 9, .NET 10, .NET 11 |
| Python | Python 3.10, Python 3.11, Python 3.12, Python 3.13, Python 3.14, Python 3.15 |
| Node.js | Node.js 22, Node.js 24, Node.js 26 |
| Go | Go 1.24 or later |
| Java | Java 8, Java 11, Java 17, Java 21, Java 25 |
| PowerShell | PowerShell 7.4, PowerShell 7.6 |
| Custom handlers | 1.0 |

1. The [C# in-process model](https://learn.microsoft.com/en-us/azure/azure-functions/functions-dotnet-class-library) isn't supported. You need to [migrate your .NET project to the isolated worker model](https://learn.microsoft.com/en-us/azure/azure-functions/migrate-dotnet-to-isolated-model). For .NET 11 project SDK and tooling requirements, see [.NET 11 in the isolated worker model](https://learn.microsoft.com/en-us/azure/azure-functions/dotnet-isolated-process-guide#net-11).

[Section titled: Regional subscription memory quotas](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan?WT.mc_id=AZ-MVP-5004665#regional-subscription-memory-quotas)

## Regional subscription memory quotas

All Flex Consumption apps in a subscription and region share a compute quota, like a shared bucket of resources. This quota applies only to Flex Consumption apps. Other hosting plans (Consumption, Premium, and Dedicated) don't count against it. The quota limits how much total compute your Flex Consumption apps can use at the same time. If your apps try to exceed the quota, some executions and deployments might be delayed or fail, and scaling is throttled. However, you can still create new apps.

[Section titled: Default quota](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan?WT.mc_id=AZ-MVP-5004665#default-quota)

### Default quota

The default regional quota for all Flex Consumption app instances combined is **250 cores** (equivalent to **512,000 MB**). Azure Free Trial and Azure for Students subscriptions have a default regional quota of **15 cores** (equivalent to **30,720 MB**). You can use any combination of instance sizes and counts, as long as the total cores stay under the applicable quota.

To calculate the cores used, multiply the cores per instance by the number of instances:

| Instance size | Cores per instance | Formula |
| --- | --- | --- |
| 512 MB | 0.25 | instances × 0.25 |
| 2,048 MB | 1 | instances × 1 |
| 4,096 MB | 2 | instances × 2 |

[Section titled: Quota examples](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan?WT.mc_id=AZ-MVP-5004665#quota-examples)

### Quota examples

Each of these scenarios reaches the standard 250-core quota. Because Azure Free Trial and Azure for Students subscriptions have a 15-core default quota, these examples don't apply to them. When the quota is reached, apps in the region stop scaling:

| Scenario | Calculation | Total cores |
| --- | --- | --- |
| One 512-MB app at 1,000 instances | 1,000 × 0.25 | 250 |
| Two 512-MB apps at 250 and 750 instances | (250 + 750) × 0.25 | 250 |
| One 2,048-MB app at 250 instances | 250 × 1 | 250 |
| Two 2,048-MB apps at 100 and 150 instances | (100 + 150) × 1 | 250 |
| One 4,096-MB app at 125 instances | 125 × 2 | 250 |
| One 4,096-MB app at 100 instances + one 2,048-MB app at 50 instances | (100 × 2) + (50 × 1) | 250 |

[Section titled: Important notes](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan?WT.mc_id=AZ-MVP-5004665#important-notes)

### Important notes

- Flex Consumption rapidly scales based on [concurrency](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan?WT.mc_id=AZ-MVP-5004665#concurrency) settings, so apps frequently acquire and release cores from the quota as demand changes.
- Flex Consumption apps that scale to zero, or instances marked to scale in and delete, don't count against the quota.
- Always ready instances count against quota.
- The Azure portal provides a **Flex Consumption Quota tool**. Open any Flex Consumption app in your subscription, select **Diagnose and solve problems**, search for `Flex Consumption Quota`, and then choose a region. The tool displays recommendations, current quota information, and historical usage views.
- You can increase this quota pending capacity review, such as from 250 cores to 1,000 cores or more. To request a larger quota, create a support ticket or contact your Microsoft account team.

[Section titled: Deprecated properties and settings](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan?WT.mc_id=AZ-MVP-5004665#deprecated-properties-and-settings)

## Deprecated properties and settings

In the Flex Consumption plan, many standard application settings and site configuration properties are deprecated or moved. Don't use these settings when you automate function app resource creation. For more information, see [Flex Consumption plan deprecations](https://learn.microsoft.com/en-us/azure/azure-functions/functions-app-settings#flex-consumption-plan-deprecations).

[Section titled: Considerations](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan?WT.mc_id=AZ-MVP-5004665#considerations)

## Considerations

Keep these considerations in mind when using the Flex Consumption plan:

- **Apps per plan**: You can only have one app per Flex Consumption plan.
- **Host**: The app initialization times out after 30 seconds. When your function app takes longer than 30 seconds to start, you might see gRPC-related `System.TimeoutException` entries logged. You can't currently configure this timeout. For more information, see [this host work item](https://github.com/Azure/azure-functions-host/issues/10482).
- **Durable Functions**: Azure Storage and Durable Task Scheduler are the only supported [storage providers](https://learn.microsoft.com/en-us/azure/durable-task/common/durable-task-storage-providers?pivots=durable-functions&toc=/azure/durable-task/durable-functions/toc.json) for Durable Functions when hosted in the Flex Consumption plan. See [recommendations](https://learn.microsoft.com/en-us/azure/durable-task/durable-functions/durable-functions-azure-storage-provider#flex-consumption-plan) when hosting Durable Functions in the Flex Consumption plan.
- **Virtual network integration and resource provider registration**: You must have the `Microsoft.App` Azure resource provider registered in your subscription to integrate to a virtual network, which is needed for subnet delegation. The Azure portal and Azure CLI enforce registration at app creation time since you can enable virtual network integration at any point after your app is created. To register this provider, [follow these instructions](https://learn.microsoft.com/en-us/azure/azure-resource-manager/management/resource-providers-and-types#register-resource-provider). The subnet delegation required by Flex Consumption apps is `Microsoft.App/environments`.
- **Triggers**: Code-package apps support all triggers in a Flex Consumption plan, but the Blob storage trigger only supports the [Event Grid source](https://learn.microsoft.com/en-us/azure/azure-functions/functions-event-grid-blob-trigger). During the container image preview, the Azure Service Bus extension and Durable Functions aren't supported. For more information, see [HTTP and non-HTTP triggers](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-os-level-dependencies#http-and-non-http-triggers). Non-C# function apps must use version `[4.0.0, 5.0.0)` of the [extension bundle](https://learn.microsoft.com/en-us/azure/azure-functions/extension-bundles), or a later version.
- **Regions**: While the Flex Consumption plan is available in many Azure regions, it doesn't currently support all regions. To learn more, see [View currently supported regions](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to#view-currently-supported-regions).
- **Deployments**: Deployment slots aren't currently supported. For code-package deployments, see [Site update strategies in Flex Consumption](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-site-updates) and [Recover from a bad Flex Consumption plan deployment](https://learn.microsoft.com/en-us/azure/azure-functions/functions-rollback-deployments). For container image updates and rollback guidance, see [Update and roll back an image](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-os-level-dependencies#update-and-roll-back-an-image).
- **Scale**: The lowest maximum scale is currently `1`. The highest currently supported value is `1000`.
- **PowerShell managed dependencies**: Flex Consumption doesn't support [managed dependencies in PowerShell](https://learn.microsoft.com/en-us/azure/azure-functions/functions-reference-powershell#managed-dependencies-feature). You must instead [upload modules with app content](https://learn.microsoft.com/en-us/azure/azure-functions/functions-reference-powershell#including-modules-in-app-content).
- **Certificates**: Flex Consumption uses site-scoped certificates, a model where certificates are scoped to your individual app rather than shared across a webspace. Managed certificates and App Service certificates are supported. For more information, see [Configure site-scoped certificates](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to#configure-site-scoped-certificates).
- **Time zones**: `WEBSITE_TIME_ZONE` and `TZ` app settings aren't currently supported when running on Flex Consumption plan.
- **Plan migration**: In-place migration of an existing function app from another hosting plan to the Flex Consumption plan isn't supported. You also can't migrate your app from Flex Consumption to another plan. To move to Flex Consumption, you must create a new function app in a Flex Consumption plan and redeploy your code.

[Azure Functions hosting options](https://learn.microsoft.com/en-us/azure/azure-functions/functions-scale) [Create and manage function apps in the Flex Consumption plan](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to)

Reading mode disabled

* * *

## Feedback

* * *

## Additional resources

Training

Learning path

[DevOps foundations for the transition to agentic DevOps - Training](https://learn.microsoft.com/en-us/training/paths/az-401-devops-foundations-prerequisites/?source=recommendations)

Draft prerequisite inventory of existing modules, copied without content changes.

Certification

[Microsoft Certified: Agentic AI Business Solutions Architect Expert - Certifications](https://learn.microsoft.com/en-us/credentials/certifications/agentic-ai-business-solutions-architect/?source=recommendations)

As an AI-first solution architect, you lead the transformation of enterprise operations by envisioning and implementing AI-powered architecture.

* * *

- Last updated on 12/16/2026
