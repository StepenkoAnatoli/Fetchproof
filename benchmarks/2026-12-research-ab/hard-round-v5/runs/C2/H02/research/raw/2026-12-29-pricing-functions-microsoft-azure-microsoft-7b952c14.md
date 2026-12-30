---
url: https://azure.microsoft.com/en-us/pricing/details/functions/
retrieved: 2026-12-29
command: firecrawl scrape https://azure.microsoft.com/en-us/pricing/details/functions/ --only-main-content --max-age 0 --format markdown,rawHtml --json
statusCode: 200
transport: firecrawl-cli
completeness: full
title: Pricing - Functions | Microsoft Azure
---
# Azure Functions pricing

- [Request a pricing quote](https://azure.microsoft.com/en-us/contact/pricing/)
- [Try Azure for free](https://azure.microsoft.com/en-us/free/)

## Execute event-driven serverless code functions with an end-to-end development experience

Azure Functions provide a serverless development experience supporting a robust set of event triggers and data bindings.

## Explore pricing options

- ### Pay as you go







Pay for compute capacity by the second, with no long-term commitments or upfront payments. Increase or decrease consumption on demand.





[Learn more](https://azure.microsoft.com/en-us/pricing/purchase-options/pay-as-you-go/)

- ### Azure savings plan for compute







Save money across select compute services globally by committing to spend a fixed hourly amount for 1 or 3 years, unlocking lower prices until you reach your hourly commitment. Suited for dynamic workloads while accommodating for planned or unplanned changes.





[Learn more](https://azure.microsoft.com/en-us/pricing/offers/savings-plan-compute/)


Apply filters to customize pricing options to your needs.

Prices are estimates only and are not intended as actual price quotes. Actual pricing may vary depending on the type of agreement entered with Microsoft, date of purchase, and the currency exchange rate. Prices are calculated based on US dollars and converted using London closing spot rates that are captured in the two business days prior to the last business day of the previous month end. If the two business days prior to the end of the month fall on a bank holiday in major markets, the rate setting day is generally the day immediately preceding the two business days. This rate applies to all transactions during the upcoming month. Sign in to the [Azure pricing calculator](https://azure.microsoft.com/en-us/pricing/calculator/) to see pricing based on your current program/offer with Microsoft. Contact an [Azure sales specialist](https://azure.microsoft.com/en-us/contact/pricing/) for more information on pricing or to request a price quote. See [frequently asked questions](https://azure.microsoft.com/en-us/pricing/) about Azure pricing.

Region:

Currency:

Display pricing by:

US government entities are eligible to purchase Azure Government services from a licensing solution provider with no upfront financial commitment, or directly through a pay-as-you-go online subscription.

[Learn more](https://azure.microsoft.com/en-us/explore/global-infrastructure/government/)

Important—The price in R$ is merely a reference; this is an international transaction and the final price is subject to exchange rates and the inclusion of IOF taxes. An eNF will not be issued.

US government entities are eligible to purchase Azure Government services from a licensing solution provider with no upfront financial commitment, or directly through a pay-as-you-go online subscription.

[Learn more](https://azure.microsoft.com/en-us/explore/global-infrastructure/government/)

Important—The price in R$ is merely a reference; this is an international transaction and the final price is subject to exchange rates and the inclusion of IOF taxes. An eNF will not be issued.

## Flex Consumption

When creating your plan you can choose from a list of memory instance sizes. Azure Functions flex consumption plan is billed based on two modes:

- **On Demand** – event driven instances scaled based on configured per instance concurrency. Billed only when instances are executing functions, with no minimum instance count required. You will be billed for the total amount of memory provisioned while each On-Demand instance is executing functions, and for the total number of executions.
- **Always Ready** – an optional number of instances that can be configured to be always enabled and assigned to different triggers and functions of the app. You will be billed for the total amount of memory provisioned for a baseline while each Always Ready instance is idle; for the total amount of memory provisioned for the execution time each Always Ready instance is executing functions; and for the total number of executions.

Flex consumption plan pricing includes a monthly free grant of 250,000 executions and 100,000 GB-s of resource consumption per month per subscription in pay-as-you-go on-demand pricing across all function apps in that subscription.

| Meter | Free Grant (Per Month) | Pay as you go | 1 year savings plan | 3 year savings plan |
| --- | --- | --- | --- | --- |
| On Demand Execution Time1 | 100,000 GB-s | $0.000026/GB-s | $0.000022/GB-s<br>~17% savings | $0.000022/GB-s<br>~17% savings |
| On Demand Total Executions1 | 250,000 executions | $0.40 per million executions | $0.332 per million executions<br>~17% savings | $0.332 per million executions<br>~17% savings |
| Always Ready Baseline |  | $0.000004/GB-s | $0.000004/GB-s<br>~17% savings | $0.000004/GB-s<br>~17% savings |
| Always Ready Execution Time |  | $0.000016/GB-s | $0.000014/GB-s<br>~17% savings | $0.000014/GB-s<br>~17% savings |
| Always Ready Total Executions |  | $0.40 per million executions | $0.332 per million executions<br>~17% savings | $0.332 per million executions<br>~17% savings |

1Free grants apply to the on-demand meters on paid, consumption subscriptions only.

## Consumption

Azure Functions consumption plan is billed based on per-second resource consumption and executions. Consumption plan pricing includes a monthly free grant of 1 million requests and 400,000 GB-s of resource consumption per month per subscription in pay-as-you-go pricing across all function apps in that subscription. Azure Functions Premium plan provides enhanced performance and is billed on a per second basis based on the number of vCPU-s and GB-s your Premium Functions consume. Customers can also run Functions within their App Service plan at regular App Service plan [rates](https://azure.microsoft.com/en-us/pricing/details/app-service/).


| Meter | Free Grant (Per Month) | Pay as you go |
| --- | --- | --- |
| Execution Time2 | 400,000 GB-s | $0.000016/GB-s |
| Total Executions2 | 1 million executions | $0.20 per million executions |

2Free grants apply to paid, consumption subscriptions only.

**Note**—A storage account is created by default with each Functions app. The storage account is not included in the free grant. Standard [storage rates](https://azure.microsoft.com/en-us/pricing/details/storage/files/) and [networking rates](https://azure.microsoft.com/en-us/pricing/details/bandwidth/) charged separately as applicable.

View details on [regional availability](https://azure.microsoft.com/en-us/regions/services/)

## Premium plan

Azure Functions Premium plan provides the same features and scaling mechanism used on the Consumption plan (based on number of events) with no cold start, enhanced performance and VNET access. Billing for the Premium plan is based on the number of core seconds and memory allocated across instances. There is no execution charge with the Premium plan. At least one instance must be allocated at all times per plan. To learn more, see Azure Premium Plan details.

When creating or scaling your plan, you can choose between three instance sizes. You will be billed for the total number of cores and memory provisioned, per second that each instance is allocated to you. Your app can automatically scale out to multiple instances as needed.

| Meter | Pay as you go | 1 year savings plan | 3 year savings plan |
| --- | --- | --- | --- |
| vCPU duration | vCPU:<br> $126.29 vCPU/month | vCPU:<br> $104.83 vCPU/month<br>~17% savings | vCPU:<br> $104.83 vCPU/month<br>~17% savings |
| Memory duration | Memory:<br> $8.979 GB/month | Memory:<br> $7.453 GB/month<br>~17% savings | Memory:<br> $7.453 GB/month<br>~17% savings |

## Durable task scheduler

Durable task scheduler provides a managed backend for durable execution. As a feature of Azure Functions, it provides high performance, reliability, and an easy monitoring experience for stateful orchestrations.

**Dedicated Plan:**

- Single tenant with dedicated resources
- Up to 2,000 actions\* dispatched per second
- 50 GB of orchestration data storage per capacity unit
- SLA of 99.95%
- 90-day max retention of orchestration data storage


| Dedicated Plan Meter | Price |
| --- | --- |
| 1 Capacity Unit(CU)\* | $500.001/month1 |

\*Capacity Unit (CU) is a measure of resources allocated to your durable task scheduler. Each CU represents a pre-allocated amount of CPU, memory, and storage resources. A single CU guarantees the dispatch of a certain number of actions and provides a defined amount of storage. If additional performance and storage are needed, more CUs can be purchased. For high availability, 3 CUs are required to distribute workloads across multiple scheduler instances.

+Action is a message dispatched by the durable task scheduler to your application, triggering the execution of orchestrator, activity, or entity functions. The number of actions that can be dispatched per second in Dedicated Plan is determined by the Capacity Units (CUs) allocated to the durable task scheduler.

**Consumption Plan:**

- Pay per use with no upfront cost
- Up to 500 actions\* dispatched per second
- SLA of 99.9%
- 30-day max retention of orchestration data storage


| Consumption Plan Meter | Price |
| --- | --- |
| 1 action dispatched | $0.003 per action |

+Action is a message dispatched by the durable task scheduler to your application, triggering the execution of orchestrator, activity, or entity functions.

Please see [https://aka.ms/dts-billing](https://aka.ms/dts-billing) for detailed Durable Task Scheduler billing information

## Functions on Azure Arc-enabled Kubernetes (In Preview)

Now in Preview, Functions can run on pre-provisioned Kubernetes clusters in Azure Kubernetes Service or on Arc-enabled clusters on-premises and in other clouds. This capability is currently free\* during Preview.

\*Note customers will still pay for the underlying Kubernetes infrastructure and are responsible for managing and scaling their own node pools. Learn more about the capabilities of Functions on Azure Arc.

## Executions

Functions are billed based on total number of requested executions each month for all functions. Executions are counted each time a function is executed in response to an event, triggered by a binding. The first million executions are included free each month.

## Resource consumption

In the Consumption plan, functions are billed based on observed resource consumption measured in gigabyte seconds (GB-s). Observed resource consumption is calculated by multiplying average memory size in gigabytes by the time in milliseconds it takes to execute the function. Memory used by a function is measured by rounding up to the nearest 128 MB, up to the maximum memory size of 1,536 MB, with execution time calculated by rounding up to the nearest 1 ms. The minimum execution time and memory for a single function execution is 100 ms and 128 mb respectively. Consumption plan pricing includes a monthly free grant of 400,000 GB-s.


To learn more about Flex Consumption resource consumption billing model see [Azure Functions Flex Consumption](https://aka.ms/flexconsumption/pricingpagelinktodocs).

Azure Functions can be used with [Azure IoT Edge](https://azure.microsoft.com/en-us/pricing/details/iot-edge/) at no charge.

## Functions Proxies

The same pricing applies to Functions Proxies. A proxy is a function that is triggered by an HTTP request. Memory used by a proxy is less than 128 MB. Proxy execution time is the round-trip time (request to response), because the proxy needs to stay up to keep the HTTP connection alive. If a proxy triggers a function, the function execution and memory usage is counted separately.

## Consumption pricing example

A function with observed memory consumption of 512 MB executes 3,000,000 times during the month and has an execution duration of one second. Monthly billing would be calculated as follows:


## Resource Consumption Billing Calculation

| Resource consumption (seconds) |
| Executions | 3 million executions |
| Execution duration (seconds) | 1 second |
| Resource consumption Total | 3 million seconds |
| Resource consumption (GB-s) |
| Resource consumption converted to GBs | 512 MB / 1,024 MB |
| Execution time (seconds) | 3 million seconds |
| Total GB-s | 1.5 million GB-s |
| Billable resource consumption |
| Resource consumption | 1.5 million GB-s |
| Monthly free grant | 400,000 GB-s |
| Total billable consumption | 1.1 million GB-s |
| Monthly resource consumption cost |
| Billable resource consumption | 1.1 million GB-s |
| Resource consumption price | $0.000016/GB-s |
| Total cost | $17.60 |

## Executions billing calculation

| Billable executions |
| Total monthly executions | 3 million executions |
| Monthly free executions | 1 million executions |
| Monthly billable executions | 2 million executions |
| Monthly executions cost |
| Monthly billable executions | 2 million executions |
| Price per million executions | $0.20 |
| Monthly execution cost | $0.40 |

## Total consumption billing calculation

| Total monthly cost |
| Monthly resource consumption cost | $17.60 |
| Monthly executions cost | $0.40 |
| Total monthly cost | $18 |

## More information

- Functions can also be hosted on [Azure App Service](https://azure.microsoft.com/en-us/pricing/details/app-service/), [Azure Container Apps](https://azure.microsoft.com/en-us/pricing/details/container-apps/)
- Check out [Azure Functions documentation](https://docs.microsoft.com/en-us/azure/azure-functions/) for the latest information
- Azure Functions [developer reference](https://docs.microsoft.com/en-us/azure/azure-functions/functions-reference)

## Azure pricing and purchasing options

![](https://azure.microsoft.com/cdn-classic/cvt-cb9930a4b3e21a1f73d88f25d204a39d4837ba26d076ead7ad4e15cc54568fea/images/shared/sundog/templates/pricing/purchase-options.png)

### Connect with us directly

Get a walkthrough of Azure pricing. Understand pricing for your cloud solution, learn about cost optimization and request a custom proposal.

[Talk to a sales specialist](https://azure.microsoft.com/en-us/contact/pricing/)

### See ways to purchase

Purchase Azure services through the Azure website, a Microsoft representative, or an Azure partner.

[Explore your options](https://azure.microsoft.com/en-us/pricing/purchase-options/)

## Additional resources

![](https://azure.microsoft.com/cdn-classic/cvt-cb9930a4b3e21a1f73d88f25d204a39d4837ba26d076ead7ad4e15cc54568fea/svg/computer15.svg)

### [Azure Functions](https://azure.microsoft.com/en-us/products/functions/)

Learn more about Azure Functions features and capabilities.

![](https://azure.microsoft.com/cdn-classic/cvt-cb9930a4b3e21a1f73d88f25d204a39d4837ba26d076ead7ad4e15cc54568fea/svg/calculator02.svg)

### [Pricing calculator](https://azure.microsoft.com/en-us/pricing/calculator/?service=functions)

Estimate your expected monthly costs for using any combination of Azure products.

![](https://azure.microsoft.com/cdn-classic/cvt-cb9930a4b3e21a1f73d88f25d204a39d4837ba26d076ead7ad4e15cc54568fea/svg/documents13.svg)

### [SLA](https://azure.microsoft.com/en-us/support/legal/sla/functions/)

Review the Service Level Agreement for Azure Functions.

![](https://azure.microsoft.com/cdn-classic/cvt-cb9930a4b3e21a1f73d88f25d204a39d4837ba26d076ead7ad4e15cc54568fea/svg/documents04.svg)

### [Documentation](https://docs.microsoft.com/en-us/azure/azure-functions/)

Review technical tutorials, videos, and more Azure Functions resources.

Talk to a sales specialist for a walk-through of Azure pricing. Understand pricing for your cloud solution.

[Request a pricing quote](https://azure.microsoft.com/en-us/contact/pricing/#contact-sales)

Get free cloud services and a $200 credit to explore Azure for 30 days.

[Try Azure for free](https://azure.microsoft.com/en-us/free/)

Added to estimate.
Press 'v' to view on calculator

Can we help you?

Ask Microsoft​

Ask questions or make requests to the web AI assistant. Use the text input at the bottom to send messages.
