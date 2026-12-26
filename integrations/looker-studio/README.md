# Looker Studio connector

Puts Alugence results into a Looker Studio report. Until it is listed in Google's gallery, add it yourself:

1. Open [script.google.com](https://script.google.com) and start a new project.
2. Replace `Code.gs` with the file in this folder.
3. In Project settings, turn on "Show appsscript.json", then replace that file too.
4. Press Deploy, Test deployments, and copy the Head deployment ID.
5. Open `https://lookerstudio.google.com/datasources/create?connectorId=DEPLOYMENT_ID`.
6. Paste a read-only API key from Workspace settings. Choose a project and a table.

If your app runs at another address, change `API` at the top of `Code.gs` and `urlFetchWhitelist` in `appsscript.json`.

Orders and leads are not available through API keys, so they are not offered here.
