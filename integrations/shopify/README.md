# Shopify theme snippet

Use this when you want visits joined to orders and the question asked in the cart. Orders, products and refunds come through the normal Shopify connection.

1. In your theme code, add a snippet called `alugence.liquid` with the contents of the file here.
2. Put your website key in the first line. You find it in Settings, Connections.
3. Add `{% render 'alugence' %}` just before `</body>` in `theme.liquid`.
4. For the question, add `{% render 'alugence', question: true %}` inside the cart form instead of, or as well as, step 3.

The snippet saves two cart attributes, `alugence_ref` and `alugence_heard`. Shopify copies them to the order, and the app reads them from there.
