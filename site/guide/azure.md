<!-- Translate Twitch chat with Azure Translator · GGTranslate | Set up Azure Translator in GGTranslate with a key from your own Microsoft account, and choose a limit that keeps you inside your allowance. -->
# Azure Translator

Use Microsoft’s translator with a key from your own Azure account.

## Set it up

1. Create a Translator resource in Azure and copy its key and region.
2. In GGTranslate, open **Engines** and add **Azure Translator**.
3. Press **Allow Azure** and accept your browser’s request.
4. Enter the key and the region, such as `uksouth`. Leave the region empty for a global single-service resource.
5. Save, and [test it](engines.md#test-an-engine).

The key stays in this browser. GGTranslate stops at 100,000 characters a day and 1,990,000 a month unless you change that. Check [Azure’s prices](https://azure.microsoft.com/en-us/pricing/details/translator/) for your plan.
