# The website script

A small script that links a visit from an AI assistant to the order or enquiry it led to. It does nothing on other visits.

## Add it

Copy your line from Settings, Connections, Your website. Put it before `</head>` on every page. It looks like this:

```html
<script async src="https://app.alugence.ai/t.js" data-key="YOUR_KEY"></script>
```

On WordPress, use our plugin. On Shopify, use the theme snippet.

## Forms

Add `data-alugence` to a form and the script adds a hidden field called `alugence_ref` when the visit came from AI. Send that field to your CRM with the rest of the form. If your form tool has its own hidden fields, name one `alugence_ref` and the script fills it.

## Ask “How did you hear about us?”

Put this on your thank-you page:

```html
<div data-alugence-question data-record="ORDER_NUMBER" data-kind="order"></div>
```

Use `data-kind="lead"` and your lead's ID for an enquiry form.

## Cookies and consent

Until a visitor agrees, the script stores nothing on their device. The reference lives only in the page they are on. When they agree, tell the script and it will remember the visit until checkout:

```js
window.alugence.consent(true);
```

Call `window.alugence.consent(false)` to forget it. By default it is kept for 30 days. Change that with `data-days`, up to 180.

It never collects names, email addresses, form answers or IP addresses.
