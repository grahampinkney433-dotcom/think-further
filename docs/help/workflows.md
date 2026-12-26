# Workflows and routines

Set up a job once and let it run. Find them under Actions, Workflows.

## A routine

One question the assistant answers on a schedule and emails to your team, such as “What changed last week, and what should we do first?” It only reads. It never changes anything.

## A workflow

A list of up to eight steps. Each step can use the result of the one before.

| Step | What it does |
| --- | --- |
| Look something up | Asks the assistant about your results |
| Write or reshape text | Writes from the last result |
| Make content | Makes a brief, article or answer page in Content |
| Check a page | Reads a page and lists its problems |
| Wait for approval | Stops until a person says yes |
| Email it | Sends the last result |
| Tell Slack or a webhook | Sends it to the addresses in workspace settings |
| Add a task | Puts a job on your board |

It can start when you press Run, on a schedule, or when something happens, such as a drop in mentions.

## Run it for a whole list

Give the workflow columns, such as `Page`. Then paste a list, and it runs once for each line. To use the value in a step, write the column name in double curly brackets. The editor shows how.

## What it will not do

- It never publishes anything.
- An email to someone outside your team needs an approval step before it.
- It stops when your credits run out, and says so.

Everything waiting for a person is under Actions, Reviews and activity.
