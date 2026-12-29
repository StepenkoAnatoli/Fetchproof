---
url: https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to
retrieved: 2026-12-29
command: firecrawl scrape https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to --only-main-content --max-age 0 --format markdown,rawHtml --json
statusCode: 200
transport: firecrawl-cli
completeness: partial
omitted: Firecrawl reports the page ended at the URL asked for with another query, so the capture may be that page, not the one asked for
title: Create and Manage Function Apps in a Flex Consumption Plan | Microsoft Learn
---
* * *

Note

Access to this page requires authorization. You can try [signing in](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#) or changing directories.


Access to this page requires authorization. You can try changing directories.


# Create and manage function apps in the Flex Consumption plan

This article shows you how to create function apps hosted in the [Flex Consumption plan](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan) in Azure Functions. It also shows you how to manage certain features of a Flex Consumption plan hosted app.

The create and deployment procedures in this article apply to apps that use code packages. To create or configure a Flex Consumption function app that uses a container image for OS-level dependencies, see [Use OS-level dependencies via containers with Azure Functions Flex Consumption](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-os-level-dependencies).

Function app resources are language-specific. Make sure to choose your preferred code development language at the beginning of the article.

[Section titled: Prerequisites](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#prerequisites)

## Prerequisites

- An Azure account with an active subscription. If you don't already have one, you can [create an account for free](https://azure.microsoft.com/pricing/purchase-options/azure-account?cid=msft_learn_c8d41e79-f330-3f9c-62e7-194f2fe67e3c).

- **[Azure CLI](https://learn.microsoft.com/en-us/cli/azure/install-azure-cli)**: used to create and manage resources in Azure. When using the Azure CLI on your local computer, make sure to use version 2.60.0, or a later version. You can also use [Azure Cloud Shell](https://learn.microsoft.com/en-us/azure/cloud-shell/overview), which has the correct Azure CLI version.


- For Go apps, use Azure CLI version `2.87.0` or later. Run `az version` to verify your installed version.

- **[Visual Studio Code](https://learn.microsoft.com/en-us/azure/azure-functions/functions-develop-vs-code)**: used to create and develop apps, create Azure resources, and deploy code projects to Azure. When using Visual Studio Code, make sure to also install the latest [Azure Functions extension](https://marketplace.visualstudio.com/items?itemName=ms-azuretools.vscode-azurefunctions). You can also install the [Azure Tools extension pack](https://marketplace.visualstudio.com/items?itemName=ms-vscode.vscode-node-azure-pack).

- While not required to create a Flex Consumption plan app, you need a code project to be able to deploy to and validate a new function app. Complete the first part of one of these quickstart articles, where you create a code project with an HTTP triggered function:


  - [Create an Azure Functions project from the command line](https://learn.microsoft.com/en-us/azure/azure-functions/how-to-create-function-azure-cli)
  - [Create an Azure Functions project using Visual Studio Code](https://learn.microsoft.com/en-us/azure/azure-functions/how-to-create-function-vs-code)

To create an app in a new Flex Consumption plan during a Maven deployment, you must create your local app project and then update the project's pom.xml file. For more information, see [Create a Java Flex Consumption app using Maven](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#create-and-deploy-your-app-by-using-maven)

Return to this article after you create and run the local project, but before you're asked to create Azure resources. You create the function app and other Azure resources in the next section.

[Section titled: Create a Flex Consumption app](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#create-a-flex-consumption-app)

## Create a Flex Consumption app

This section shows you how to create a code-package function app in the Flex Consumption plan by using either the Azure CLI, Azure portal, or Visual Studio Code. For an example of creating an app in a Flex Consumption plan by using Bicep or ARM templates, see the [Flex Consumption repository](https://github.com/Azure-Samples/azure-functions-flex-consumption-samples/blob/main/README.md#iac-samples-overview).

You can skip this section if you choose to instead [create and deploy your app using Maven](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#create-and-deploy-your-app-by-using-maven).

To support your function code, you need to create three resources:

- A [resource group](https://learn.microsoft.com/en-us/azure/azure-resource-manager/management/overview), which is a logical container for related resources.
- A [Storage account](https://learn.microsoft.com/en-us/azure/storage/common/storage-account-create), which is used to maintain state and other information about your functions.
- A function app in the Flex Consumption plan, which provides the environment for executing your function code. A function app maps to your local function project and lets you group functions as a logical unit for easier management, deployment, and sharing of resources in the Flex Consumption plan.

- [Azure CLI](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#tabpanel_1_azure-cli)
- [Azure portal](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#tabpanel_1_azure-portal)
- [Visual Studio Code](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#tabpanel_1_vs-code)

1. If you haven't done so already, sign in to Azure:

Azure CLI






```azurecli
az login
```


The [`az login`](https://learn.microsoft.com/en-us/cli/azure/reference-index#az-login) command signs you into your Azure account.

2. Use the `az functionapp list-flexconsumption-locations` command to review the list of regions that currently support Flex Consumption in alphabetical order.

Azure CLI






```azurecli
az functionapp list-flexconsumption-locations --query "sort_by(@, &name)[].{Region:name}" -o table
```


3. Create a resource group in one of the currently supported regions listed by the command in the previous step.

Azure CLI






```azurecli
az group create --name <RESOURCE_GROUP> --location <REGION>
```


In the previous command, replace `<RESOURCE_GROUP>` with a value that's unique in your subscription and `<REGION>` with one of the currently supported regions. The [az group create](https://learn.microsoft.com/en-us/cli/azure/group#az-group-create) command creates a resource group.

4. Create a general-purpose storage account in your resource group and region:

Azure CLI






```azurecli
az storage account create --name <STORAGE_NAME> --location <REGION> --resource-group <RESOURCE_GROUP> --sku Standard_LRS --allow-blob-public-access false
```


In the previous example, replace `<STORAGE_NAME>` with a name that's appropriate to you and unique in Azure Storage. Names must contain three to 24 characters consisting of numbers and lowercase letters only. `Standard_LRS` specifies a general-purpose account that Azure Functions supports according to [storage account requirements](https://learn.microsoft.com/en-us/azure/azure-functions/storage-considerations#storage-account-requirements). The [az storage account create](https://learn.microsoft.com/en-us/cli/azure/storage/account#az-storage-account-create) command creates the storage account.



Important



The storage account is used to store important app data, sometimes including the application code itself. You should limit access from other apps and users to the storage account.

5. Create the function app in Azure:



Azure CLI







```azurecli
az functionapp create --resource-group <RESOURCE_GROUP> --name <APP_NAME> --storage-account <STORAGE_NAME> --flexconsumption-location <REGION> --runtime dotnet-isolated --runtime-version 8.0
```



[C# apps that run in-process](https://learn.microsoft.com/en-us/azure/azure-functions/functions-dotnet-class-library) aren't currently supported when running in a Flex Consumption plan.





Azure CLI







```azurecli
az functionapp create --resource-group <RESOURCE_GROUP> --name <APP_NAME> --storage-account <STORAGE_NAME> --flexconsumption-location <REGION> --runtime java --runtime-version 17
```





Azure CLI







```azurecli
az functionapp create --resource-group <RESOURCE_GROUP> --name <APP_NAME> --storage-account <STORAGE_NAME> --flexconsumption-location <REGION> --runtime node --runtime-version 22
```





Azure CLI







```azurecli
az functionapp create --resource-group <RESOURCE_GROUP> --name <APP_NAME> --storage-account <STORAGE_NAME> --flexconsumption-location <REGION> --runtime python --runtime-version 3.11
```



For Python apps, Python 3.10 is also currently supported.





Azure CLI







```azurecli
az functionapp create --resource-group <RESOURCE_GROUP> --name <APP_NAME> --storage-account <STORAGE_NAME> --flexconsumption-location <REGION> --runtime powershell --runtime-version 7.6
```





Azure CLI







```azurecli
az functionapp create --resource-group <RESOURCE_GROUP> --name <APP_NAME> --storage-account <STORAGE_NAME> --flexconsumption-location <REGION> --runtime go --runtime-version 1.0 --functions-version 4
```



In this example, replace both `<RESOURCE_GROUP>` and `<STORAGE_NAME>` with the resource group and the name of the account you used in the previous step, respectively. Also replace `<APP_NAME>` with a globally unique name appropriate to you. The `<APP_NAME>` is also the default domain name server (DNS) domain for the function app. The [`az functionapp create`](https://learn.microsoft.com/en-us/cli/azure/functionapp#az-functionapp-create) command creates the function app in Azure.

The `az functionapp create` command creates a function app running in the Flex Consumption plan.

Because you created the app without specifying [always ready instances](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#set-always-ready-instance-counts), your app only incurs costs when actively executing functions. The command also creates an associated Azure Application Insights instance in the same resource group, with which you can monitor your function app and view logs. For more information, see [Monitor Azure Functions](https://learn.microsoft.com/en-us/azure/azure-functions/functions-monitoring).


1. In the [Azure portal](https://portal.azure.com/), from the menu or the **Home** page, select **Create a resource**.

2. Select **Get started** and then **Create** under **Function App**.

3. Under **Select a hosting option**, choose **Flex Consumption** \> **Select**.

4. On the **Basics** page, use the function app settings as specified in the following table:






| Setting | Suggested value | Description |
| --- | --- | --- |
| **Subscription** | Your subscription | The subscription in which you create your new function app. |
| **[Resource Group](https://learn.microsoft.com/en-us/azure/azure-resource-manager/management/overview)** | _myResourceGroup_ | Name for the new resource group in which you create your function app. |
| **Function App name** | Globally unique name | Name that identifies your new function app. Valid characters are `a-z` (case insensitive), `0-9`, and `-`. |
| **Region** | Preferred region | Select a [region](https://azure.microsoft.com/regions/) that's near you or near other services that your functions can access. Unsupported regions aren't displayed. For more information, see [View currently supported regions](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to#view-currently-supported-regions). |
| **Runtime stack** | Preferred language | Choose one of the supported language runtime stacks. In-portal editing using Visual Studio Code for the Web is currently only available for Node.js, PowerShell, and Python apps. C# class library and Java functions must be [developed locally](https://learn.microsoft.com/en-us/azure/azure-functions/functions-develop-local#local-development-environments). |
| **Version** | Language version | Choose a supported version of your language runtime stack. |
| **Instance size** | Default | Determines the amount of instance memory allocated for each instance of your app. For more information, see [Instance sizes](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#instance-sizes). |

5. On the **Storage** page, accept the default behavior of creating a new [default host storage account](https://learn.microsoft.com/en-us/azure/azure-functions/storage-considerations) or choose to use an existing storage account.


6. On the **Monitoring** page, make sure that **Enable Application Insights** is selected. Accept the default to create a new Application Insights instance, or else choose to use an existing instance. When you create an Application Insights instance, you're also asked to select a Log Analytics **Workspace**.

7. On the **Authentication** page, change the **Authentication type** to **Managed identity** for all resources. With this option, a user-assigned managed identity is also created that your app uses to access these Azure resources using Microsoft Entra ID authentication. Managed identities with Microsoft Entra ID provides the highest level of security for connecting to Azure resources.

8. Accept the default options in the remaining tabs and then select **Review + create** to review the app configuration you chose.

9. When you're satisfied, select **Create** to provision and deploy the function app and related resources.

10. Select the **Notifications** icon in the upper-right corner of the portal and watch for the **Deployment succeeded** message.

11. Select **Go to resource** to view your new function app. You can also select **Pin to dashboard**. Pinning makes it easier to return to this function app resource from your dashboard.

![Screenshot of deployment notification.](https://learn.microsoft.com/en-us/azure/includes/media/functions-create-function-app-portal/function-app-create-notification-new.png)


1. Press F1, and in the command pallet enter **Azure Functions: Create function app in Azure...(Advanced)**.

2. If you're not signed in, you're prompted to **Sign in to Azure**. You can also **Create a free Azure account**. After signing in from the browser, go back to Visual Studio Code.

3. Following the prompts, provide this information:






| Prompt | Selection |
| --- | --- |
| Enter a globally unique name for the new function app. | Type a globally unique name that identifies your new function app and then select Enter. Valid characters for a function app name are `a-z`, `0-9`, and `-`. |
| Select a hosting plan. | Choose **Flex Consumption**. |
| Select a runtime stack. | Choose one of the supported language stack versions. |
| Select a resource group for new resources. | Choose **Create new resource group** and type a resource group name, like `myResourceGroup`, and then select enter. You can also select an existing resource group. |
| Select a location for new resources. | Select a location in a supported [region](https://azure.microsoft.com/regions/) near you or near other services that your functions access. Unsupported regions aren't displayed. |
| Select a storage account. | Choose **Create new storage account** and at the prompt provide a globally unique name for the new storage account used by your function app and then select Enter. Storage account names must be between 3 and 24 characters long and can contain only numbers and lowercase letters. You can also select an existing account. |
| Select an Application Insights resource for your app. | Choose **Create new Application Insights resource** and at the prompt provide the name for the instance used to store runtime data from your functions. |



A notification appears after your function app is created. Select **View Output** in this notification to view the creation and deployment results, including the Azure resources that you created.


[Section titled: Deploy your code project](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#deploy-your-code-project)

## Deploy your code project

This section applies to Flex Consumption apps that use code packages. For deployment, these apps use a Blob storage container to host .zip package files that contain your project code and all libraries that are required for your app to run. For more information, see [Deployment](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#deployment). To deploy a container image instead, see [Use OS-level dependencies via containers with Azure Functions Flex Consumption](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-os-level-dependencies).

You can skip this section if you choose to instead [create and deploy your app using Maven](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#create-and-deploy-your-app-by-using-maven).

You can choose to deploy your project code to an existing function app using various tools:

Go deployment requires [Azure Functions Core Tools](https://learn.microsoft.com/en-us/azure/azure-functions/functions-run-local#install-the-azure-functions-core-tools) version `4.12` or later. Run `func --version` to verify your installed version.

- [Azure CLI](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#tabpanel_2_azure-cli-publish)
- [Continuous Deployment](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#tabpanel_2_continuous-deployment)
- [Core Tools](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#tabpanel_2_core-tools)
- [Visual Studio Code](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#tabpanel_2_vs-code-publish)

You can use the Azure CLI to upload a deployment package file to the deployment share for a function app in Azure. To make this deployment, you must produce a .zip package file that can run when the package is mounted to your app.

This package file must contain all of the build output files and referenced libraries required for your project to run.

For projects with a large number of libraries, package the root of your project file and request a [remote build](https://learn.microsoft.com/en-us/azure/azure-functions/functions-deployment-technologies#remote-build).

For Python projects, package the root of your project file and always request a [remote build](https://learn.microsoft.com/en-us/azure/azure-functions/functions-deployment-technologies#remote-build). Using a remote build prevents potential issues that can occur when you build a project on Windows to be deployed on Linux.

For Go projects, use Core Tools to create a ready-to-run .zip package locally, then deploy that package with the Azure CLI. Don't request a remote build for Go packages created by `func pack`.

1. Using your preferred development tool, build the code project.

2. Create a .zip file that contains the output of the build directory. For more information, see [Project structure](https://learn.microsoft.com/en-us/azure/azure-functions/dotnet-isolated-process-guide#project-structure).

3. When required, sign in to your Azure account and select the active subscription by using the [`az login`](https://learn.microsoft.com/en-us/cli/azure/reference-index#az-login) command.

Azure CLI






```azurecli
az login
```

4. Run the [`az functionapp deployment source config-zip`](https://learn.microsoft.com/en-us/cli/azure/functionapp/deployment/source#az-functionapp-deployment-source-config-zip) command to deploy the application package located in the relative `<FILE_PATH>`.

Azure CLI






```azurecli
az functionapp deployment source config-zip --src <FILE_PATH> --name <APP_NAME> --resource-group <RESOURCE_GROUP>
```


1. Using your preferred development tool, build the code project.

2. Create a .zip file that contains the output of the build directory. For more information, see [Folder structure](https://learn.microsoft.com/en-us/azure/azure-functions/functions-reference-java#folder-structure).

3. When required, sign in to your Azure account and select the active subscription by using the [`az login`](https://learn.microsoft.com/en-us/cli/azure/reference-index#az-login) command.

Azure CLI






```azurecli
az login
```

4. Run the [`az functionapp deployment source config-zip`](https://learn.microsoft.com/en-us/cli/azure/functionapp/deployment/source#az-functionapp-deployment-source-config-zip) command to deploy the application package located in the relative `<FILE_PATH>`.

Azure CLI






```azurecli
az functionapp deployment source config-zip --src <FILE_PATH> --name <APP_NAME> --resource-group <RESOURCE_GROUP>
```


1. Create a .zip file that contains the root directory of your code project. For more information, see [Folder structure](https://learn.microsoft.com/en-us/azure/azure-functions/functions-reference-powershell#folder-structure).

2. When required, sign in to your Azure account and select the active subscription by using the [`az login`](https://learn.microsoft.com/en-us/cli/azure/reference-index#az-login) command.

Azure CLI






```azurecli
az login
```

3. Run the [`az functionapp deployment source config-zip`](https://learn.microsoft.com/en-us/cli/azure/functionapp/deployment/source#az-functionapp-deployment-source-config-zip) command to deploy the application package located in the relative `<FILE_PATH>`.

Azure CLI






```azurecli
az functionapp deployment source config-zip --src <FILE_PATH> --name <APP_NAME> --resource-group <RESOURCE_GROUP>
```


1. Create a .zip file that contains the root directory of your code project. For more information, see [Folder structure](https://learn.microsoft.com/en-us/azure/azure-functions/functions-reference-node#folder-structure).

2. When required, sign in to your Azure account and select the active subscription by using the [`az login`](https://learn.microsoft.com/en-us/cli/azure/reference-index#az-login) command.

Azure CLI






```azurecli
az login
```

3. Run the [`az functionapp deployment source config-zip`](https://learn.microsoft.com/en-us/cli/azure/functionapp/deployment/source#az-functionapp-deployment-source-config-zip) command to deploy the application package located in the relative `<FILE_PATH>`.

Azure CLI






```azurecli
az functionapp deployment source config-zip --src <FILE_PATH> --name <APP_NAME> --resource-group <RESOURCE_GROUP> --build-remote true
```


Make sure to set `--build-remote true` to perform a [remote build](https://learn.microsoft.com/en-us/azure/azure-functions/functions-deployment-technologies#remote-build).


1. Create a .zip file that contains the root directory of your code project. For more information, see [Folder structure](https://learn.microsoft.com/en-us/azure/azure-functions/functions-reference-python#folder-structure).

2. When required, sign in to your Azure account and select the active subscription by using the [`az login`](https://learn.microsoft.com/en-us/cli/azure/reference-index#az-login) command.

Azure CLI






```azurecli
az login
```

3. Run the [`az functionapp deployment source config-zip`](https://learn.microsoft.com/en-us/cli/azure/functionapp/deployment/source#az-functionapp-deployment-source-config-zip) command to deploy the application package located in the relative `<FILE_PATH>`.

Azure CLI






```azurecli
az functionapp deployment source config-zip --src <FILE_PATH> --name <APP_NAME> --resource-group <RESOURCE_GROUP> --build-remote true
```


Make sure to set `--build-remote true` to perform a [remote build](https://learn.microsoft.com/en-us/azure/azure-functions/functions-deployment-technologies#remote-build).


1. In your root project folder, run this Core Tools command to build and package your Go project:

Console






```console
func pack
```


By default, the output .zip file has the same name as your project folder.

2. When required, sign in to your Azure account and select the active subscription using the [`az login`](https://learn.microsoft.com/en-us/cli/azure/reference-index#az-login) command.

Azure CLI






```azurecli
az login
```

3. Run the [`az functionapp deployment source config-zip`](https://learn.microsoft.com/en-us/cli/azure/functionapp/deployment/source#az-functionapp-deployment-source-config-zip) command to deploy the package located in `<ZIP_FILE_PATH>`.

Azure CLI






```azurecli
az functionapp deployment source config-zip --resource-group <RESOURCE_GROUP> --name <APP_NAME> --src <ZIP_FILE_PATH>
```


Azure Functions provides both a custom GitHub Action and a custom Azure Pipelines Task to support continuous deployment. To learn how to incorporate these tools into your CI/CD pipelines, see the following guides:

- [Build and deploy using Azure Pipelines](https://learn.microsoft.com/en-us/azure/azure-functions/functions-how-to-azure-devops)
- [Build and deploy using GitHub Actions](https://learn.microsoft.com/en-us/azure/azure-functions/functions-how-to-github-actions)

1. In your root project folder, run this [`func azure functionapp publish`](https://learn.microsoft.com/en-us/azure/azure-functions/functions-core-tools-reference#func-azure-functionapp-publish) command:

Console






```console
func azure functionapp publish <APP_NAME>
```


In this example, replace `<APP_NAME>` with the name of your app. A successful deployment shows results similar to the following output (truncated for simplicity):


```
    ...

    Getting site publishing info...
    Creating archive for current directory...
    Performing remote build for functions project.

    ...

    Deployment successful.
    Remote build succeeded!
    Syncing triggers...
    Functions in msdocs-azurefunctions-qs:
        HttpExample - [httpTrigger]
            Invoke url: https://msdocs-azurefunctions-qs.azurewebsites.net/api/httpexample

```

2. In your local terminal or command prompt, run this command to get the URL endpoint value, including the access key:








```
func azure functionapp list-functions <APP_NAME> --show-keys
```


In this example, again replace `<APP_NAME>` with the name of your app.

3. Copy the returned endpoint URL and key, which you use to invoke the function endpoint.


Important

Deploying to an existing function app always overwrites the contents of that app in Azure.

1. In the command palette, enter and then select **Azure Functions: Deploy to Function App**.

2. Select the function app you just created. When prompted about overwriting previous deployments, select **Deploy** to deploy your function code to the new function app resource.

3. When deployment is completed, select **View Output** to view the creation and deployment results, including the Azure resources that you created. If you miss the notification, select the bell icon in the lower-right corner to see it again.

![Screenshot of the View Output window.](https://learn.microsoft.com/en-us/azure/includes/media/functions-publish-project-vscode/function-create-notifications.png)


[Section titled: Create and deploy your app by using Maven](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#create-and-deploy-your-app-by-using-maven)

## Create and deploy your app by using Maven

You can use Maven to create a Flex Consumption hosted function app and the required resources during deployment by modifying the `pom.xml` file.

1. Create a Java code project by completing the first part of one of these quickstart articles:

   - [Create an Azure Functions project from the command line](https://learn.microsoft.com/en-us/azure/azure-functions/how-to-create-function-azure-cli?pivots=programming-language-java)
   - [Create an Azure Functions project using Visual Studio Code](https://learn.microsoft.com/en-us/azure/azure-functions/how-to-create-function-vs-code?pivot=programming-language-java)
2. In your Java code project, open the `pom.xml` file and make these changes to create your function app in the Flex Consumption plan:

   - Change the value of `<properties>.<azure.functions.maven.plugin.version>` to `1.34.0`.

   - In the `<plugin>.<configuration>` section for the `azure-functions-maven-plugin`, add or uncomment the `<pricingTier>` element as follows:

     XML






     ```xml
     <pricingTier>Flex Consumption</pricingTier>
     ```
3. (Optional) Customize the Flex Consumption plan in your Maven deployment by also including these elements in the `<plugin>.<configuration>` section: .

   - `<instanceSize>` \- sets the [instance memory](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#instance-sizes) size for the function app. The default value is `2048`.
   - `<maximumInstances>` \- sets the highest value for the maximum instances count of the function app.
   - `<alwaysReadyInstances>` \- sets the [always ready instance counts](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#always-ready-instances) with child elements for HTTP trigger groups (`<http>`), Durable Functions groups (`<durable>`), and other specific triggers (`<my_function>`). When you set any instance count greater than zero, you pay for these instances whether your functions execute or not. For more information, see [Billing](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#billing).
4. Before you can deploy, sign in to your Azure subscription by using the Azure CLI.

Azure CLI






```azurecli
az login
```


The [`az login`](https://learn.microsoft.com/en-us/cli/azure/reference-index#az-login) command signs you into your Azure account.

5. Use the following command to deploy your code project to a new function app in Flex Consumption.

Console






```console
mvn azure-functions:deploy
```


Maven uses settings in the `pom.xml` template to create your function app in a Flex Consumption plan in Azure, along with the other required resources. If these resources already exist, the code is deployed to your function app, overwriting any existing code.


[Section titled: Create and deploy your Go app](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#create-and-deploy-your-go-app)

## Create and deploy your Go app

Go support is generally available on Flex Consumption. Follow the [Go command line quickstart](https://learn.microsoft.com/en-us/azure/azure-functions/how-to-create-function-azure-cli?pivots=programming-language-go) to create and deploy an app. For other hosting plans, including Linux Elastic Premium and Dedicated previews, see the [Go developer reference](https://learn.microsoft.com/en-us/azure/azure-functions/functions-reference-go#hosting-plan-support).

[Section titled: Configure virtual network integration](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#configure-virtual-network-integration)

## Configure virtual network integration

You can enable [virtual network integration](https://learn.microsoft.com/en-us/azure/azure-functions/functions-networking-options#virtual-network-integration) for your app in a Flex Consumption plan when you create your app or at a later time. Before you enable virtual network integration, review the networking behavior and subnet requirements specific to Flex Consumption.

[Section titled: How Flex Consumption networking works](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#how-flex-consumption-networking-works)

### How Flex Consumption networking works

Flex Consumption instances don't each use a unique IP address from the subnet you integrate the app with. Instead, a pool of platform-managed network gateways (internal to the Flex Consumption infrastructure) uses IP addresses from the subnet to serve all apps integrated with that subnet. This IP multiplexing architecture is fundamentally different from Premium plans, where each instance uses one IP address from the subnet.

The _40 IPs per app_ guideline ensures there are enough IP addresses for the platform gateway pool and other infrastructure components but it's not an enforced limit. Plan for this minimum when sizing your subnet, but understand that actual IP consumption is typically lower. The platform dynamically allocates IPs from the shared gateway pool as apps integrated with the subnet scale out.

[Section titled: Subnet sizing and requirements](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#subnet-sizing-and-requirements)

### Subnet sizing and requirements

Choose an appropriately sized subnet for your Flex Consumption apps. The following table provides guidance based on your scenario:

| Scenario | Recommended CIDR | Usable IPs | Notes |
| --- | --- | --- | --- |
| Single Flex app | `/27` | 27 | Minimum supported subnet size for one app |
| Multiple Flex apps in one subnet | `/26` | 59 | Recommended when hosting multiple apps and for high-scale workloads (1,000+ instances); provides adequate gateway capacity |

[Section titled: Subnet delegation](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#subnet-delegation)

#### Subnet delegation

- Delegate the subnet to `Microsoft.App/environments`. This delegation differs from Premium and Dedicated plans, which use `Microsoft.Web/serverFarms`.
- [Register](https://learn.microsoft.com/en-us/azure/azure-resource-manager/management/resource-providers-and-types#register-resource-provider) the `Microsoft.App` resource provider in your subscription.

[Section titled: Subnet usage restrictions](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#subnet-usage-restrictions)

#### Subnet usage restrictions

- The subnet can't already be used for private endpoints or service endpoints, and it can't be delegated to other hosting plans or services.
- You can't share the same subnet between an Azure Container Apps environment and a Flex Consumption app.

[Section titled: Subnet sharing](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#subnet-sharing)

#### Subnet sharing

- You can share the same subnet with more than one app running in a Flex Consumption plan. However, because networking resources are shared across all apps, one function app can affect the performance of others on the same subnet. Consider the aggregate demand when packing multiple apps into a small subnet.
- The subnet and app must be in the same region.

[Section titled: IP allocation and planning](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#ip-allocation-and-planning)

#### IP allocation and planning

- Flex Consumption apps don't assign a unique IP address to each instance. Instead, a pool of network gateways uses IP addresses from the subnet. The guideline of reserving 40 IPs per app helps ensure there are sufficient IP addresses for the gateway pool and other infrastructure components, but actual usage is typically lower.
- A `/27` subnet (27 usable IPs) is sufficient for a single app supporting up to 1,000 instances due to IP multiplexing. For multiple apps or high-scale workloads, use a `/26` subnet to provide adequate gateway capacity.
- When many apps share a subnet and many scale out with significant outbound traffic, outbound network throughput can become a bottleneck rather than IP addresses being exhausted. Evaluate performance at your planned production scale.

[Section titled: Enable virtual network integration when you create the app](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#enable-virtual-network-integration-when-you-create-the-app)

### Enable virtual network integration when you create the app

The examples in this section assume that your account already contains a [virtual network and subnet](https://learn.microsoft.com/en-us/azure/virtual-network/quick-create-cli#create-a-virtual-network-and-subnet).

- [Azure CLI](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#tabpanel_3_azure-cli)
- [Azure portal](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#tabpanel_3_azure-portal)
- [Visual Studio Code](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#tabpanel_3_vs-code)

Enable virtual network integration by running the [`az functionapp create`](https://learn.microsoft.com/en-us/cli/azure/functionapp#az-functionapp-create) command and including the `--vnet` and `--subnet` parameters. The subnet must be delegated to `Microsoft.App/environments` and must be at least `/27` in size. For more information, see [Subnet sizing and requirements](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#subnet-sizing-and-requirements).

1. [Create the virtual network and subnet](https://learn.microsoft.com/en-us/azure/virtual-network/quick-create-cli#create-a-virtual-network-and-subnet), if you don't have one already.

2. Complete steps 1-4 in [Create a Flex Consumption app](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#create-a-flex-consumption-app) to create the resources required by your app.

3. Run the [`az functionapp create`](https://learn.microsoft.com/en-us/cli/azure/functionapp#az-functionapp-create) command, including the `--vnet` and `--subnet` parameters, as in this example:



Azure CLI







```azurecli
az functionapp create --resource-group <RESOURCE_GROUP> --name <APP_NAME> --storage-account <STORAGE_NAME> --flexconsumption-location <REGION> --runtime go --runtime-version 1.0 --functions-version 4 --vnet <VNET_RESOURCE_ID> --subnet <SUBNET_NAME>
```





Azure CLI







```azurecli
az functionapp create --resource-group <RESOURCE_GROUP> --name <APP_NAME> --storage-account <STORAGE_NAME> --flexconsumption-location <REGION> --runtime <RUNTIME_NAME> --runtime-version <RUNTIME_VERSION> --vnet <VNET_RESOURCE_ID> --subnet <SUBNET_NAME>
```



The `<VNET_RESOURCE_ID>` value is the resource ID for the virtual network, which is in the format: `/subscriptions/<SUBSCRIPTION_ID>/resourceGroups/<RESOURCE_GROUP>/providers/Microsoft.Network/virtualNetworks/<VNET_NAME>`. You can use this command to get a list of virtual network IDs, filtered by `<RESOURCE_GROUP>`: `az network vnet list --resource-group <RESOURCE_GROUP> --output tsv --query "[]".id`.


Use these steps to create your function app with virtual network integration and related Azure resources.

1. In the [Azure portal](https://portal.azure.com/), from the menu or the **Home** page, select **Create a resource**.

2. Select **Get started** and then **Create** under **Function App**.

3. Under **Select a hosting option**, choose **Flex Consumption** \> **Select**.

4. On the **Basics** page, use the function app settings as specified in the following table:






| Setting | Suggested value | Description |
| --- | --- | --- |
| **Subscription** | Your subscription | The subscription in which you create your new function app. |
| **[Resource Group](https://learn.microsoft.com/en-us/azure/azure-resource-manager/management/overview)** | _myResourceGroup_ | Name for the new resource group in which you create your function app. |
| **Function App name** | Globally unique name | Name that identifies your new function app. Valid characters are `a-z` (case insensitive), `0-9`, and `-`. |
| **Region** | Preferred region | Select a [region](https://azure.microsoft.com/regions/) that's near you or near other services that your functions can access. Unsupported regions aren't displayed. For more information, see [View currently supported regions](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to#view-currently-supported-regions). |
| **Runtime stack** | Preferred language | Choose one of the supported language runtime stacks. In-portal editing using Visual Studio Code for the Web is currently only available for Node.js, PowerShell, and Python apps. C# class library and Java functions must be [developed locally](https://learn.microsoft.com/en-us/azure/azure-functions/functions-develop-local#local-development-environments). |
| **Version** | Language version | Choose a supported version of your language runtime stack. |
| **Instance size** | Default | Determines the amount of instance memory allocated for each instance of your app. For more information, see [Instance sizes](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#instance-sizes). |

5. On the **Storage** page, accept the default behavior of creating a new [default host storage account](https://learn.microsoft.com/en-us/azure/azure-functions/storage-considerations) or choose to use an existing storage account.


6. In the **Networking** tab, set **Enable public access** to **Off** and **Enable network injection** to **On**.

7. For **Virtual network**, select or create a virtual network that is in the same region as your app.

8. Set **Enable VNet integration** to **On** and select or create a subnet.

9. Select **Review - create** to review the app configuration you chose, and then select **Create** to provision and deploy the function app with virtual networking.

10. Select the **Notifications** icon in the upper-right corner of the portal and watch for the **Deployment succeeded** message.

11. Select **Go to resource** to view your new function app. You can also select **Pin to dashboard**. Pinning makes it easier to return to this function app resource from your dashboard.


You can't currently enable virtual networking when you use Visual Studio Code to create your app.

For end-to-end examples of how to create apps in Flex Consumption with virtual network integration, see these resources:

- [Flex Consumption: HTTP to Event Hubs using virtual network integration](https://github.com/Azure-Samples/azure-functions-flex-consumption-samples/blob/main/README.md)
- [Flex Consumption: triggered from Service Bus using virtual network integration](https://github.com/Azure-Samples/azure-functions-flex-consumption-samples/blob/main/README.md)

[Section titled: Modify or remove virtual network integration](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#modify-or-remove-virtual-network-integration)

### Modify or remove virtual network integration

You can add, change, or remove virtual network integration for an existing app.

- [Azure CLI](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#tabpanel_4_azure-cli)
- [Azure portal](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#tabpanel_4_azure-portal)
- [Visual Studio Code](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#tabpanel_4_vs-code)

Use the [`az functionapp vnet-integration add`](https://learn.microsoft.com/en-us/cli/azure/functionapp/vnet-integration#az-functionapp-vnet-integration-add) command to enable virtual network integration to an existing function app:

Azure CLI

```azurecli
az functionapp vnet-integration add --resource-group <RESOURCE_GROUP> --name <APP_NAME> --vnet <VNET_RESOURCE_ID> --subnet <SUBNET_NAME>
```

Use the [`az functionapp vnet-integration remove`](https://learn.microsoft.com/en-us/cli/azure/functionapp/vnet-integration#az-functionapp-vnet-integration-remove) command to disable virtual network integration in your app:

Azure CLI

```azurecli
az functionapp vnet-integration remove --resource-group <RESOURCE_GROUP> --name <APP_NAME>
```

Use the [`az functionapp vnet-integration list`](https://learn.microsoft.com/en-us/cli/azure/functionapp/vnet-integration#az-functionapp-vnet-integration-list) command to list the current virtual network integrations for your app:

Azure CLI

```azurecli
az functionapp vnet-integration list --resource-group <RESOURCE_GROUP> --name <APP_NAME>
```

You can integrate your existing app with an existing virtual network and subnet in the portal.

1. In your function app page in the [Azure portal](https://portal.azure.com/), expand **Settings** in the left menu and select **Networking**.

2. Under **Outbound traffic configuration**, select **Not configured**.

3. In the **Virtual Network Integration** page, select **Add virtual network integration**.

4. Select an existing **Virtual network** and **Subnet** and select **Connect**.


You can't currently configure virtual networking in Visual Studio Code.

[Section titled: Troubleshoot networking issues with Application Insights](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#troubleshoot-networking-issues-with-application-insights)

### Troubleshoot networking issues with Application Insights

[Application Insights](https://learn.microsoft.com/en-us/azure/azure-functions/functions-monitoring) is the first place to look when a Flex Consumption app shows DNS failures, dependency timeouts, or other connectivity symptoms. It captures what your code observed at runtime: exceptions, outbound dependency calls, and end-to-end execution behavior. This helps you distinguish application-level failures from underlying platform or network issues.

The following Application Insights tables are most useful for networking investigations:

| Table | What it shows | Use it for |
| --- | --- | --- |
| `traces` | Runtime, host, `ILogger`, and scale-controller logs. On Flex Consumption, deployment initialization details also appear here. | Host startup problems, cold start behavior, deployment failures, and DNS failures that surface through host or dependency logs. |
| `requests` | One entry per HTTP invocation, with duration, result code, and success. | High-latency HTTP triggers, 4xx and 5xx failures, and confirming that the app is receiving and serving requests. |
| `exceptions` | Runtime and user exceptions, including stack traces. | Root-cause investigation for DNS, Azure Storage, Azure Key Vault, module-not-found, timeout, and similar runtime failures. |
| `dependencies` | Outgoing HTTP, SQL, Service Bus, and other dependency calls, with timing and failure codes. | "Works locally but fails on Flex Consumption" symptoms, and DNS, TLS, or authentication failures on outbound calls caused by virtual network, DNS, or NAT behavior. |
| `customMetrics` | Aggregated metrics such as duration and success or failure counts. | Trend analysis, sudden drops in success rate, and spikes in duration that indicate scaling or stuck executions. |
| `FunctionAppLogs` (resource log) | Platform-level function app logs sent to Azure Monitor Logs. | When Application Insights data is missing or incomplete, or for control-plane and host-level issues such as binding failures. |
| `AzureActivity` | Control-plane operations such as start, stop, sync triggers, delete, and list keys. | Auditing configuration changes and diagnosing trigger registration issues (sync trigger failures are common). |

[Section titled: Example queries](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#example-queries)

#### Example queries

Use these starter queries in the **Logs** experience of your Application Insights resource. Replace `<APP_NAME>` with the name of your function app.

Host startup or deployment failures (Flex Consumption specific):

Kusto

```kusto
traces
| where timestamp > ago(1d)
| where cloud_RoleName == "<APP_NAME>"
| where message contains "Starting" or message contains "host"
| project timestamp, message, customDimensions
| order by timestamp desc
```

HTTP trigger issues, latency, or 5xx errors:

Kusto

```kusto
requests
| where timestamp > ago(1h)
| where cloud_RoleName == "<APP_NAME>"
| project timestamp, name, resultCode, duration, success, url, operation_Name
| order by timestamp desc
```

Common exceptions grouped by type, such as DNS, Key Vault, Storage, or language-runtime modules:

Kusto

```kusto
exceptions
| where timestamp > ago(1d)
| where cloud_RoleName == "<APP_NAME>"
| summarize count() by type, innermostMessage
| order by count_ desc
```

Outbound dependency failures (DNS, TLS, authentication, virtual network routing):

Kusto

```kusto
dependencies
| where timestamp > ago(2h)
| where cloud_RoleName == "<APP_NAME>"
| where success == false
| project timestamp, target, resultCode, duration, type, data
```

Non-HTTP trigger that isn't firing (queue, blob, or Event Grid triggers). A common cause is that the trigger registration succeeded but the listener didn't enable; the related exceptions appear in scale-controller traces:

Kusto

```kusto
traces
| where timestamp > ago(2h)
| where message contains "listener" or message contains "trigger"
```

[Section titled: Troubleshoot network performance](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#troubleshoot-network-performance)

### Troubleshoot network performance

When a Flex Consumption app integrates with a subnet smaller than the recommended size, you might experience performance degradation as the app scales. This problem can also happen if you integrate many apps with the same subnet when they scale out and have significant outbound traffic.

[Section titled: Symptoms of undersized subnets](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#symptoms-of-undersized-subnets)

#### Symptoms of undersized subnets

Monitor for these symptoms, which indicate that outbound capacity rather than IP addresses is the limiting factor:

- Increased latency on outbound calls to dependencies
- Connection timeouts to external services
- These issues increase as the app scales up, not as a sudden outage

Important

Scale-out itself isn't blocked by subnet size. The app continues to add instances even if the subnet is undersized. Performance degradation occurs instead of a hard scale limit.

[Section titled: Monitoring and mitigation](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#monitoring-and-mitigation)

#### Monitoring and mitigation

- **Instrument Application Insights with outbound dependency latency metrics**: where this metric provides an early warning signal for undersized subnets.
- **Load-test at production scale before settling on subnet size** to validate that your subnet sizing can handle your expected workload.
- **Monitor with Azure Monitor**: Go to **Virtual Network** \> **Subnet** in Azure Monitor to see IP allocation data via Azure Resource Graph and KQL queries.
- **Right-size your subnet** according to the guidance in the previous section. A `/27` minimum is strongly recommended; a `/26` is recommended for multiple apps.

Note

Use at least a `/27` subnet to ensure adequate platform stability. Subnets significantly smaller than `/27` might experience gateway creation problems with no explicit error message.

[Section titled: Configure deployment settings](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#configure-deployment-settings)

## Configure deployment settings

In the Flex Consumption plan, an Azure Blob Storage container holds the deployment package with your app's code. By default, deployments use the same storage account (`AzureWebJobsStorage`) and connection string that the Functions runtime uses to maintain your app. The `DEPLOYMENT_STORAGE_CONNECTION_STRING` application setting stores the connection string. However, you can designate a blob container in a separate storage account as the deployment source for your code. You can also change the authentication method used to access the container.

A customized deployment source should meet these criteria:

- The storage account must already exist.
- The container to use for deployments must also exist.
- When more than one app uses the same storage account, each app should have its own deployment container. Using a unique container for each app prevents deployment packages from being overwritten, which would happen if apps shared the same container.

When you configure deployment storage authentication, keep these considerations in mind:

- As a security best practice, use managed identities when connecting to Azure Storage from your apps. For more information, see [Connections](https://learn.microsoft.com/en-us/azure/azure-functions/manage-connections).
- When you use a connection string to connect to the deployment storage account, the application setting that contains the connection string must already exist.
- When you use a user-assigned managed identity, you link the provided identity to the function app. You also assign the `Storage Blob Data Contributor` role scoped to the deployment storage account to the identity.
- When you use a system-assigned managed identity, you create an identity when a valid system-assigned identity doesn't already exist in your app. When a system-assigned identity exists, you assign the `Storage Blob Data Contributor` role scoped to the deployment storage account to the identity.

To configure deployment settings when you create your function app in the Flex Consumption plan:

- [Azure CLI](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#tabpanel_5_azure-cli)
- [Azure portal](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#tabpanel_5_azure-portal)
- [Visual Studio Code](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#tabpanel_5_vs-code)

Use the [`az functionapp create`](https://learn.microsoft.com/en-us/cli/azure/functionapp#az-functionapp-create) command and supply these extra options that customize deployment storage:

| Parameter | Description |
| --- | --- |
| `--deployment-storage-name` | The name of the deployment storage account. |
| `--deployment-storage-container-name` | The name of the container in the account to contain your app's deployment package. |
| `--deployment-storage-auth-type` | The authentication type to use for connecting to the deployment storage account. Accepted values include `StorageAccountConnectionString`, `UserAssignedIdentity`, and `SystemAssignedIdentity`. |
| `--deployment-storage-auth-value` | When using `StorageAccountConnectionString`, set this parameter to the name of the application setting that contains the connection string to the deployment storage account. When you set `UserAssignedIdentity`, set this parameter to the name of the resource ID of the identity you want to use. |

This example creates a function app in the Flex Consumption plan with a separate deployment storage account and user assigned identity:

Azure CLI

```azurecli
az functionapp create --resource-group <RESOURCE_GROUP> --name <APP_NAME> --storage-account <STORAGE_NAME> --runtime dotnet-isolated --runtime-version 8.0 --flexconsumption-location "<REGION>" --deployment-storage-name <DEPLOYMENT_ACCOUNT_NAME> --deployment-storage-container-name <DEPLOYMENT_CONTAINER_NAME> --deployment-storage-auth-type UserAssignedIdentity --deployment-storage-auth-value <MI_RESOURCE_ID>
```

You can't currently configure deployment storage when creating your app in the Azure portal. To configure deployment storage during app creation, use Azure CLI to create your app.

You can use the portal to modify the deployment settings of an existing app, as detailed in the next section.

You can't currently configure deployment storage when creating your app in Azure using Visual Studio Code.

You can also modify the deployment storage configuration for an existing app.

- [Azure CLI](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#tabpanel_6_azure-cli)
- [Azure portal](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#tabpanel_6_azure-portal)
- [Visual Studio Code](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#tabpanel_6_vs-code)

Use the [`az functionapp deployment config set`](https://learn.microsoft.com/en-us/cli/azure/functionapp/deployment/config#az-functionapp-deployment-config-set) command to modify the deployment storage configuration.

Azure CLI

```azurecli
az functionapp deployment config set --resource-group <RESOURCE_GROUP> --name <APP_NAME> --deployment-storage-name <DEPLOYMENT_ACCOUNT_NAME> --deployment-storage-container-name <DEPLOYMENT_CONTAINER_NAME>
```

1. In your function app page in the [Azure portal](https://portal.azure.com/), expand **Settings** in the left menu and select **Deployment settings**.

2. Under **Application package location**, select an existing **Storage account** and then select an existing empty **container** in the account.

3. Under **Storage authentication**, select your preferred authentication type:

   - When you select **Connection string**, select the name of the app setting that contains the connection string for the deployment storage account.

   - When you select **User assigned identity**, select the identity you want to use.
4. Select **Save** to update the app.


You can't currently configure deployment storage for your app in Azure by using Visual Studio Code.

[Section titled: Configure instance memory](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#configure-instance-memory)

## Configure instance memory

Set the instance memory size for your Flex Consumption plan when you create your app. For more information about supported sizes, see [Instance sizes](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#instance-sizes).

To set an instance memory size that's different from the default when creating your app:

- [Azure CLI](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#tabpanel_7_azure-cli)
- [Azure portal](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#tabpanel_7_azure-portal)
- [Visual Studio Code](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#tabpanel_7_vs-code)

Specify the `--instance-memory` parameter in your [`az functionapp create`](https://learn.microsoft.com/en-us/cli/azure/functionapp#az-functionapp-create) command. This example creates a C# app with an instance size of `4096`:

Azure CLI

```azurecli
az functionapp create --instance-memory 4096 --resource-group <RESOURCE_GROUP> --name <APP_NAME> --storage-account <STORAGE_NAME> --flexconsumption-location <REGION> --runtime dotnet-isolated --runtime-version 8.0
```

When you create your app in a Flex Consumption plan in the Azure portal, choose your instance memory size in the **Instance size** field in the **Basics** tab. For more information, see [Create a Flex Consumption app](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#create-a-flex-consumption-app).

You can't currently control the instance memory size when you use Visual Studio Code to create your app. The default size is used.

At any point, you can change the instance memory size setting used by your app.

- [Azure CLI](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#tabpanel_8_azure-cli)
- [Azure portal](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#tabpanel_8_azure-portal)
- [Visual Studio Code](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#tabpanel_8_vs-code)

This example uses the [`az functionapp scale config set`](https://learn.microsoft.com/en-us/cli/azure/functionapp/scale/config#az-functionapp-scale-config-set) command to change the instance memory size setting to 512 MB:

Azure CLI

```azurecli
az functionapp scale config set --resource-group <resourceGroup> --name <APP_NAME> --instance-memory 512
```

1. In your function app page in the [Azure portal](https://portal.azure.com/), expand **Settings** in the left menu and select **Scale and concurrency**.

2. Select an **Instance memory** option and select **Save** to update the app.


You can't currently change the instance memory size setting for your app by using Visual Studio Code.

[Section titled: Set always ready instance counts](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#set-always-ready-instance-counts)

## Set always ready instance counts

Set a specific number of always ready instances for the [Per-function scaling](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#per-function-scaling) groups or individual functions, to keep your functions loaded and ready to execute. Three special groups exist, as in per-function scaling:

- `http` \- All of the HTTP triggered functions in the app scale together into their own instances.
- `durable` \- All of the Durable triggered functions (Orchestration, Activity, Entity) in the app scale together into their own instances.
- `blob` \- All of the blob (Event Grid) triggered functions in the app scale together into their own instances.

Use `http`, `durable`, or `blob` as the name for the name value pair setting to configure always ready counts for these groups. For all other functions in the app, configure always ready for each individual function by using the format `function:<FUNCTION_NAME>=n`.

- [Azure CLI](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#tabpanel_9_azure-cli)
- [Azure portal](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#tabpanel_9_azure-portal)
- [Visual Studio Code](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#tabpanel_9_vs-code)

To define one or more always ready instance designations, use the `--always-ready-instances` parameter with the [`az functionapp create`](https://learn.microsoft.com/en-us/cli/azure/functionapp#az-functionapp-create) command. This example sets the always ready instance count for all HTTP triggered functions to `10`:

Azure CLI

```azurecli
az functionapp create --resource-group <RESOURCE_GROUP> --name <APP_NAME> --storage-account <STORAGE_NAME> --runtime <LANGUAGE_RUNTIME> --runtime-version <RUNTIME_VERSION> --flexconsumption-location <REGION> --always-ready-instances http=10
```

Azure CLI

```azurecli
az functionapp create --resource-group <RESOURCE_GROUP> --name <APP_NAME> --storage-account <STORAGE_NAME> --runtime go --runtime-version 1.0 --functions-version 4 --flexconsumption-location <REGION> --always-ready-instances http=10
```

This example sets the always ready instance count for all Durable trigger functions to `3` and sets the always ready instance count to `2` for a Service Bus triggered function named `function5`:

Azure CLI

```azurecli
az functionapp create --resource-group <RESOURCE_GROUP> --name <APP_NAME> --storage-account <STORAGE_NAME> --runtime <LANGUAGE_RUNTIME> --runtime-version <RUNTIME_VERSION> --flexconsumption-location <REGION> --always-ready-instances durable=3 function:function5=2
```

This example sets the always ready instance count to `2` for a Service Bus triggered function named `function5`:

Azure CLI

```azurecli
az functionapp create --resource-group <RESOURCE_GROUP> --name <APP_NAME> --storage-account <STORAGE_NAME> --runtime go --runtime-version 1.0 --functions-version 4 --flexconsumption-location <REGION> --always-ready-instances function:function5=2
```

You can't currently define always ready instances when creating your app in the Azure portal. To define always ready instances during app creation, use the Azure CLI to create your app.

You can use the portal to modify always ready instances on an existing app, as detailed in the next section.

You can't currently define always ready instances when creating your app in Azure using Visual Studio Code.

You can also modify always ready instances on an existing app by adding or removing instance designations or by changing existing instance designation counts.

- [Azure CLI](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#tabpanel_10_azure-cli)
- [Azure portal](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#tabpanel_10_azure-portal)
- [Visual Studio Code](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#tabpanel_10_vs-code)

This example uses the [`az functionapp scale config always-ready set`](https://learn.microsoft.com/en-us/cli/azure/functionapp/scale/config/always-ready#az-functionapp-scale-config-always-ready-set) command to change the always ready instance count for the HTTP triggers group to `10`:

Azure CLI

```azurecli
az functionapp scale config always-ready set --resource-group <RESOURCE_GROUP> --name <APP_NAME> --settings http=10
```

To remove always ready instances, use the [`az functionapp scale config always-ready delete`](https://learn.microsoft.com/en-us/cli/azure/functionapp/scale/config/always-ready#az-functionapp-scale-config-always-ready-delete) command, as in this example that removes all always ready instances from both the HTTP triggers group and also a function named `hello_world`:

Azure CLI

```azurecli
az functionapp scale config always-ready delete --resource-group <RESOURCE_GROUP> --name <APP_NAME> --setting-names http function:hello_world
```

1. In your function app page in the [Azure portal](https://portal.azure.com/), expand **Settings** in the left menu and select **Scale and concurrency**.

2. Under **Always-ready instance minimum**, type `http`, `blob`, `durable`, or a specific function name using the format `function:<FUNCTION_NAME>=n` in **Trigger** and type the **Number of always-ready instances**.

3. Select **Save** to update the app.


You can't currently modify always ready instances by using Visual Studio Code.

[Section titled: Set HTTP concurrency limits](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#set-http-concurrency-limits)

## Set HTTP concurrency limits

If you don't set specific limits, the system determines HTTP concurrency defaults for Flex Consumption plan apps based on your instance size setting. For more information, see [HTTP trigger concurrency](https://learn.microsoft.com/en-us/azure/azure-functions/functions-concurrency#http-trigger-concurrency).

Here's how you set HTTP concurrency limits for an existing app:

- [Azure CLI](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#tabpanel_11_azure-cli)
- [Azure portal](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#tabpanel_11_azure-portal)
- [Visual Studio Code](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#tabpanel_11_vs-code)

Use the [`az functionapp scale config set`](https://learn.microsoft.com/en-us/cli/azure/functionapp/scale/config#az-functionapp-scale-config-set) command to set specific HTTP concurrency limits for your app, regardless of instance size.

Azure CLI

```azurecli
az functionapp scale config set --resource-group <RESOURCE_GROUP> --name <APP_NAME> --trigger-type http --trigger-settings perInstanceConcurrency=10
```

This example sets the HTTP trigger concurrency level to `10`. After you set an HTTP concurrency value, the app maintains that value despite any changes in your app's instance size setting.

1. In your function app page in the [Azure portal](https://portal.azure.com/), expand **Settings** in the left menu and select **Scale and concurrency**.

2. Under **Concurrency per instance**, select **Assign manually** and type a specific limit.

3. Select **Save** to update the app.


You can't currently set HTTP concurrency limits by using Visual Studio Code.

[Section titled: Set site update strategy](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#set-site-update-strategy)

## Set site update strategy

The Flex Consumption plan uniquely supports two different site update strategies that control how your function app handles code deployments and configuration changes. By default, Flex Consumption plan apps use the `Recreate` strategy, which terminates currently executing functions during deployments. To enable zero-downtime deployments, you can configure the `RollingUpdate` strategy instead. For more information, see [Site update strategies in Flex Consumption](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-site-updates).

Note

Site update strategy configuration is currently in public preview and is only available through Bicep or ARM templates. You can't configure this setting by using the Azure CLI, Azure portal, or Visual Studio Code.

- [Azure CLI](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#tabpanel_12_azure-cli)
- [Azure portal](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#tabpanel_12_azure-portal)
- [Visual Studio Code](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#tabpanel_12_vs-code)

The Azure CLI doesn't currently support site update strategy configuration. Use Bicep or ARM templates as described in [Configure site update strategy](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-site-updates#configure-your-update-strategy).

The Azure portal doesn't currently support site update strategy configuration. Use Bicep or ARM templates as described in [Configure site update strategy](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-site-updates#configure-your-update-strategy).

Visual Studio Code doesn't currently support site update strategy configuration. Use Bicep or ARM templates as described in [Configure site update strategy](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-site-updates#configure-your-update-strategy).

[Section titled: Configure end-to-end TLS encryption](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#configure-end-to-end-tls-encryption)

## Configure end-to-end TLS encryption

End-to-end (E2E) TLS encryption encrypts traffic between the Azure platform front ends and the workers that run your functions.

Enable E2E TLS encryption by setting the `endToEndEncryptionEnabled` site property to `true` in an ARM or Bicep template.

For more information about how E2E TLS encryption protects traffic, see [End-to-end TLS encryption in Azure App Service](https://learn.microsoft.com/en-us/azure/app-service/overview-tls#end-to-end-tls-encryption).

Note

End-to-end TLS encryption and post-quantum key exchange protect different connection segments. `endToEndEncryptionEnabled` encrypts traffic between the platform front end and function worker; that connection negotiates TLS separately. Post-quantum key exchange applies to key establishment between a compatible client and the front end. This setting doesn't enable, disable, or require post-quantum negotiation. For details, see [Post-quantum hybrid key exchange in Azure App Service](https://learn.microsoft.com/en-us/azure/app-service/overview-tls#post-quantum-hybrid-key-exchange).

[Section titled: Configure site-scoped certificates](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#configure-site-scoped-certificates)

## Configure site-scoped certificates

Flex Consumption introduces site-scoped certificates, a new model where TLS/SSL certificates are scoped to your individual function app rather than shared across apps in the same webspace. The following table shows the supported certificate types and how each one is added to your function app:

| Certificate type | How to add | Counts toward |
| --- | --- | --- |
| [App Service Managed Certificate](https://learn.microsoft.com/en-us/azure/app-service/configure-ssl-certificate#create-a-free-managed-certificate) | Created in the portal for a custom domain | Private certificate limit |
| [App Service certificate](https://learn.microsoft.com/en-us/azure/app-service/configure-ssl-app-service-certificate) | Purchased through Azure, then imported | Private certificate limit |
| [Certificate imported from Key Vault](https://learn.microsoft.com/en-us/azure/app-service/configure-ssl-certificate#import-a-certificate-from-key-vault) | Imported from Azure Key Vault | Private certificate limit |
| Uploaded private certificate (.pfx) | [Uploaded as a PFX file](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#add-a-certificate) | Private certificate limit |
| Uploaded public certificate (.cer) | [Uploaded as a CER file](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#add-a-certificate) | Public certificate limit |

Note

Post-quantum TLS key exchange doesn't require a new or post-quantum certificate. Existing certificate requirements still apply. For details, see [Post-quantum hybrid key exchange in Azure App Service](https://learn.microsoft.com/en-us/azure/app-service/overview-tls#post-quantum-hybrid-key-exchange).

[Section titled: Considerations for site-scoped certificates](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#considerations-for-site-scoped-certificates)

### Considerations for site-scoped certificates

- Existing apps created before this feature became available don't currently have a migration path for certificates. To use site-scoped certificates, create a new Flex Consumption function app.
- Azure CLI support for managing site-scoped certificates isn't yet available. In the meantime, use the [Azure portal](https://portal.azure.com/) or [ARM/Bicep templates](https://learn.microsoft.com/en-us/azure/azure-functions/functions-infrastructure-as-code?pivots=flex-consumption-plan#site-scoped-certificates) to manage certificates.
- Each app supports a maximum of three private certificates and three public certificates.
- Private certificates must be exported as a [password-protected PFX file](https://en.wikipedia.org/w/index.php?title=X.509&section=4#Certificate_filename_extensions) that contains all intermediate certificates and the root certificate in the certificate chain.
- Elliptic Curve Cryptography (ECC) certificates are supported when uploaded as a PFX.
- Because Flex Consumption runs on Linux, your code must load certificates from file paths rather than from the Windows certificate store. First, follow the steps in [Make a certificate accessible to your code](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#make-a-certificate-accessible-to-your-code) to load certificates into the runtime environment. Then, for guidance on reading certificate files from your application code, see [Load certificates in Linux/Windows containers](https://learn.microsoft.com/en-us/azure/app-service/configure-ssl-certificate-in-code#load-certificates-in-linuxwindows-containers).

[Section titled: Add a certificate](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#add-a-certificate)

### Add a certificate

You can add certificates to your app in several ways, depending on the certificate type. Add free managed and Azure certificates directly in the portal.

Select one of the following tabs to see how to add a managed, private (.pfx), public (.cer), or Key Vault-managed certificate.

- [Bind managed certificate](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#tabpanel_13_managed-cert)
- [Upload private (.pfx)](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#tabpanel_13_private-pfx)
- [Import from Key Vault](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#tabpanel_13_key-vault)
- [Upload public (.cer)](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#tabpanel_13_public-cer)

To create and bind a free managed certificate for a custom domain:

1. In the [Azure portal](https://portal.azure.com/), go to your function app.

2. In the left menu, expand **Settings** and select **Custom domains**.

3. Select **Add custom domain**.

4. Under **TLS/SSL certificate**, select **App Service Managed Certificate**.

5. Under **TLS/SSL type**, select **SNI SSL**.

6. Complete the domain validation and select **Add**.

The managed certificate is created and bound to the custom domain automatically. It might take up to 10 minutes for the certificate to be issued.


To upload a custom private certificate that you obtained:

1. Get a certificate from your own certificate provider.

2. Export the certificate as a [password-protected PFX file](https://en.wikipedia.org/w/index.php?title=X.509&section=4#Certificate_filename_extensions). Include all intermediate certificates in the chain.

3. In the [Azure portal](https://portal.azure.com/), go to your function app.

4. In the left menu, expand **Settings** and select **Certificates**.

5. Select **Bring your own certificates (.pfx)** \> **\+ Add certificate**.

6. Under **Source**, select **Upload certificate (.pfx)**.

7. Select your .pfx file and enter the certificate password.

8. Provide a **Certificate friendly name** for identification.

9. Select **Validate**, and then select **Add**.

After the operation finishes, the certificate appears in the **Bring your own certificates (.pfx)** list.


If you use [Azure Key Vault](https://learn.microsoft.com/en-us/azure/key-vault/general/overview) to manage your certificates, you can import a PKCS12 certificate from Key Vault into your function app.

Important

For better security, use a managed identity to authenticate to Key Vault instead of a service principal.

To grant Key Vault access to a managed identity:

1. [Enable a managed identity](https://learn.microsoft.com/en-us/azure/app-service/overview-managed-identity) for your function app if you haven't already:

Azure CLI






```azurecli
az functionapp identity assign \
       --resource-group <RESOURCE_GROUP> \
       --name <APP_NAME>
```

2. Grant the managed identity the **Key Vault Certificate User** role on your key vault by using RBAC. This approach is recommended over access policies (legacy):

Azure CLI






```azurecli
# Get the principal ID of the managed identity
principalId=$(az functionapp identity show \
       --resource-group <RESOURCE_GROUP> \
       --name <APP_NAME> \
       --query principalId -o tsv)

# Assign Key Vault Certificate User role
az role assignment create \
       --role "Key Vault Certificate User" \
       --assignee "$principalId" \
       --scope "/subscriptions/<SUBSCRIPTION_ID>/resourceGroups/<RESOURCE_GROUP>/providers/Microsoft.KeyVault/vaults/<KEY_VAULT_NAME>"
```




Note



If your key vault is configured to disable public access, make sure to select **Allow trusted Microsoft services to bypass this firewall** so that the Azure Functions platform can access the vault. For more information, see [Key Vault firewall-enabled trusted services only](https://learn.microsoft.com/en-us/azure/key-vault/general/network-security#key-vault-firewall-enabled-trusted-services-only).


To import the certificate from your vault:

1. In the [Azure portal](https://portal.azure.com/), go to your function app.

2. In the left menu, expand **Settings** and select **Certificates**.

3. Select **Bring your own certificates (.pfx)** \> **\+ Add certificate**.

4. Under **Source**, select **Import from Key Vault**.

5. Select **Select key vault certificate**, and then choose the **Subscription**, **Key Vault**, and **Certificate**.

6. After you finish with your selection, choose **Select** \> **Validate**, and then select **Add**.

After the operation finishes, the certificate appears in the **Bring your own certificates (.pfx)** list.


Note

When you update your certificate in a Key Vault entry, the platform background job automatically syncs the updated certificate to your function app within 24 hours.

Public certificates are supported in the `.cer` format. Upload a public certificate to your function app when your code needs to access remote services that require certificate authentication.

1. In the [Azure portal](https://portal.azure.com/), go to your function app.

2. In the left menu, expand **Settings** and select **Certificates**.

3. Select **Public key certificates (.cer)** \> **\+ Add certificate**.

4. Select your `.cer` file and provide a **Certificate friendly name**.

5. Select **Add**.


[Section titled: Make a certificate accessible to your code](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#make-a-certificate-accessible-to-your-code)

### Make a certificate accessible to your code

After adding a certificate, you must explicitly make it accessible to your function code.

1. In the [Azure portal](https://portal.azure.com/), go to your function app.

2. In the left menu, expand **Settings** and select **Certificates**.

3. Select **Bring your own certificates (.pfx)** or **Public key certificates (.cer)**.

4. Select **...** (ellipsis) next to the certificate you want to make accessible, and then choose **Make accessible to app code**.


When you enable **Accessible to app code**, the platform loads the certificate into the runtime environment on all instances as a file.

Certificate files are named by thumbprint and placed in these directories:

| Certificate type | Path |
| --- | --- |
| Public certificates (.cer) | `/var/ssl/certs` |
| Private certificates (.pfx) | `/var/ssl/private` |

[Section titled: Renew or update a certificate](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#renew-or-update-a-certificate)

### Renew or update a certificate

Free managed certificates are automatically renewed by the platform. For all other certificates, how you update an expiring certificate depends on the certificate source:

- **Certificates imported from Key Vault**: When you renew a certificate in Key Vault, the platform background job automatically syncs the updated certificate to your function app within 24 hours. The new certificate version is loaded to all instances without any manual steps.

- **Uploaded certificates**: Upload the new certificate, and then make it accessible to your app code. If your code references the certificate by thumbprint, update any thumbprint references in your code or app settings.


[Section titled: View currently supported regions](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#view-currently-supported-regions)

## View currently supported regions

To view the list of regions that currently support Flex Consumption plans, see:

1. If you haven't done so already, sign in to Azure:

Azure CLI






```azurecli
az login
```


The [`az login`](https://learn.microsoft.com/en-us/cli/azure/reference-index#az-login) command signs you into your Azure account.

2. Use the `az functionapp list-flexconsumption-locations` command to review the list of regions that currently support Flex Consumption in alphabetical order.

Azure CLI






```azurecli
az functionapp list-flexconsumption-locations --query "sort_by(@, &name)[].{Region:name}" -o table
```


When you create an app in the [Azure portal](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-portal#create-a-flex-consumption-app) or by using [Visual Studio Code](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=vs-code#create-a-flex-consumption-app), the region list excludes currently unsupported regions.

[Section titled: Monitor your app in Azure](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#monitor-your-app-in-azure)

## Monitor your app in Azure

Azure Monitor provides these distinct sets of metrics to help you better understand how your function app runs in Azure:

- Platform metrics: provides infrastructure-level insights
- Application Insights: provides code-level insights, including traces and error logs.

If you [enable Application Insights in your app](https://learn.microsoft.com/en-us/azure/azure-functions/configure-monitoring#enable-application-insights-integration), you can:

- Track detailed execution times and dependencies
- Monitor individual function performance
- Analyze failures and exceptions
- Correlate platform metrics with application behavior by using custom queries

For more information, see [Monitor Azure Functions](https://learn.microsoft.com/en-us/azure/azure-functions/monitor-functions).

[Section titled: Supported metrics](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#supported-metrics)

### Supported metrics

Run this script to view all of the platform metrics that are currently available for your app:

Azure CLI

```azurecli
appId=$(az functionapp show --name <APP_NAME> --resource-group <RESOURCE_GROUP> --query id -o tsv)
az monitor metrics list-definitions --resource $appId --query "[].{Name:name.localizedValue,Value:name.value}" -o table
```

In this example, replace `<RESOURCE_GROUP>` and `<APP_NAME>` with your resource group and function app names. This script gets the fully qualified app ID and returns the available platform metrics in a table.

[Section titled: View metrics](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#view-metrics)

### View metrics

You can review current metrics either in the Azure portal or by using the Azure CLI.

In the Azure portal, you can also create metrics alerts and pin charts and other reports to dashboards in the portal.

- [Azure CLI](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#tabpanel_14_azure-cli)
- [Azure portal](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#tabpanel_14_azure-portal)
- [Visual Studio Code](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#tabpanel_14_vs-code)

Use this script to generate a report of the current metrics for your app:

Azure CLI

```azurecli
appId=$(az functionapp show --name <APP_NAME> --resource-group <RESOURCE_GROUP> --query id -o tsv)

echo -e "\nAlways-ready and on-demand execution counts..."
az monitor metrics list --resource $appId --metric "AlwaysReadyFunctionExecutionCount" --interval PT1H --output table
az monitor metrics list --resource $appId --metric "OnDemandFunctionExecutionCount" --interval PT1H --output table

echo -e "\nExecution units (MB-ms) in always-ready and on-demand execution counts..."
az monitor metrics list --resource $appId --metric "AlwaysReadyFunctionExecutionUnits" --interval PT1H --output table
az monitor metrics list --resource $appId --metric "OnDemandFunctionExecutionUnits" --interval PT1H --output table

echo -e "\nAlways-ready resource utilization..."
az monitor metrics list --resource $appId --metric "AlwaysReadyUnits" --interval PT1H --output table

echo -e "\nMemory utilization..."
az monitor metrics list --resource $appId --metric "AverageMemoryWorkingSet" --interval PT1H --output table
az monitor metrics list --resource $appId --metric "MemoryWorkingSet" --interval PT1H --output table

echo -e "\nInstance count and CPU utilization..."
az monitor metrics list --resource $appId --metric "InstanceCount" --interval PT1H --output table
az monitor metrics list --resource $appId --metric "CpuPercentage" --interval PT1H --output table
```

1. In your function app page in the [Azure portal](https://portal.azure.com/), select **Monitoring** \> **Metrics**. If the current chart is blank, select **\+ Add metric**.

2. With your app as the **Scope**, choose one or more of the supported **Metric** options to add to the current chart.

3. Repeat the previous step to add other metrics to the chart.

4. (Optional) Select **Save to dashboard** to add the current chart to a new or existing dashboard. Remember to include both always-ready and on-demand metrics for broad visibility.

5. (Optional) Select **New alert rule** to create an alert on a specific metric. Remember to include both always-ready and on-demand metrics for broad visibility.


You can't currently review and set metrics by using Visual Studio Code.

To learn more about metrics for Azure Functions, see [Monitor Azure Functions](https://learn.microsoft.com/en-us/azure/azure-functions/monitor-functions).

[Section titled: View logs](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#view-logs)

### View logs

When you connect your app to Application Insights, you can better analyze your app performance and troubleshoot problems during execution. In the Application Insights resource for your app:

- Use **Performance** to analyze response times and dependencies.
- Use **Failures** to identify any errors that occur after migration.
- Create custom queries in **Logs** to analyze function behavior.

For example, use this query to compare success rates by instance:

Use this query to compare success rates by instance:

Kusto

```kusto
requests
| where timestamp > ago(7d)
| summarize successCount=countif(success == true), failureCount=countif(success == false) by bin(timestamp, 1h), cloud_RoleName
| render timechart
```

Use this query to analyze the number of instances that are actively processing your function:

Kusto

```kusto
let _startTime = ago(20m); //Adjust start time as needed
let _endTime = now(); //Adjust end time as needed
let bins = 1s; //Adjust bin as needed - this will give per second results
requests
| where operation_Name == 'EventHubsTrigger' //Replace with the name of the function in the function app that you are analyzing
| where timestamp between(_startTime .. _endTime)
| make-series dcount(cloud_RoleInstance) default=0 on timestamp from _startTime to _endTime step bins
| render columnchart
```

[Section titled: View costs](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#view-costs)

### View costs

Because you can tune your app to adjust performance versus operating costs, it's important to track the costs associated with running your app in the Flex Consumption plan.

To view the current costs:

1. In your function app page in the [Azure portal](https://portal.azure.com/), select the resource group link.

2. In the resource group page, select **Cost Management** \> **Cost analysis**.

3. Review the current costs and cost trajectory of the app itself.

4. Optionally, select **Cost Management** \> **Alerts** and then **\+ Add** to create a new alert for the app.


[Section titled: Fine-tune your app](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#fine-tune-your-app)

## Fine-tune your app

The Flex Consumption plan provides several settings that you can tune to refine the performance of your app. Actual performance and costs can vary based on your app-specific workload patterns and configuration. For example, higher [memory instance sizes](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan#instance-sizes) can improve performance for memory-intensive operations but at a higher cost per active period.

Here are some adjustments you can make to fine-tune performance versus cost:

- [Adjust concurrency settings](https://learn.microsoft.com/en-us/azure/azure-functions/functions-concurrency) to maximize throughput per instance.
- [Choose the appropriate memory size](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#configure-instance-memory) for your workload. Higher memory sizes cost more but can improve performance.

[Section titled: Related content](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-how-to?tabs=azure-cli%2Cazure-cli-publish%2Cmanaged-cert&pivots=programming-language-csharp#related-content)

## Related content

- [Azure Functions Flex Consumption plan hosting](https://learn.microsoft.com/en-us/azure/azure-functions/flex-consumption-plan)
- [Azure Functions hosting options](https://learn.microsoft.com/en-us/azure/azure-functions/functions-scale)

Reading mode disabled

* * *

## Feedback

* * *

## Additional resources

Training

Learning path

[Introduction to Cloud Infrastructure: Apply Azure Skills in Guided Projects - Training](https://learn.microsoft.com/en-us/training/paths/introduction-cloud-infrastructure-apply-azure-skills-guided-projects/?source=recommendations)

Hands-on guided projects that are part of the Azure Infrastructure fundamentals content.

* * *

- Last updated on 11/09/2026
