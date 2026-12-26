# Looker Studio

Our connector puts your results into a Looker Studio report, next to your other data.

1. Make a read-only key under Workspace settings.
2. Add the connector to your Looker Studio account. Until it is listed in Google's gallery, [download it](/api/downloads/alugence-looker-studio.zip) and follow the short steps inside.
3. Paste your key, then choose a project and a table.
4. Pick the dates in the report itself.

The connector offers daily results, prompts, answers, links, wrong claims, tasks, website problems and visits. Orders and leads are not included.

## Rates

Do not average a rate. Add up the counts, then divide. In Looker Studio, make a field like this:

```
SUM(mentions) / SUM(valid_answers)
```

For citation rate, use `SUM(citations) / SUM(answers_with_citations)`.
