import { plans } from "../src/lib/config";
import { allEconomics, planEconomics } from "../src/lib/economics";

const usd = (n: number) => `$${n.toFixed(2)}`;
for (const queue of ["standard", "live"] as const) {
  console.log(`\nQueue: ${queue}`);
  const rows = allEconomics(queue).map((e) => [
    e.plan,
    {
      "core answers": e.coreAnswers,
      core: usd(e.coreCost),
      perplexity: usd(e.perplexityCost),
      analysis: usd(e.analysisCost),
      mentions: usd(e.mentionsCost),
      credits: usd(e.creditCost),
      "card fee": usd(e.cardFee),
      total: usd(e.total),
      margin: e.margin === null ? "n/a" : `${(e.margin * 100).toFixed(1)}%`,
      "worst case ex fees": usd(e.worstCaseExclFees),
      cap: usd(e.capUsd),
    },
  ]);
  console.table(Object.fromEntries(rows));
}
if (process.argv.includes("--check")) {
  const starter = planEconomics("starter");
  const errors: string[] = [];
  if ((starter.margin ?? 0) < plans.minStarterMargin) errors.push(`Starter margin ${starter.margin} is below ${plans.minStarterMargin}`);
  for (const e of allEconomics()) if (e.worstCaseExclFees > e.capUsd) errors.push(`${e.plan}: a fully spent allowance costs ${usd(e.worstCaseExclFees)}, above the ${usd(e.capUsd)} cap`);
  if (errors.length) {
    console.error(errors.join("\n"));
    process.exit(1);
  }
  console.log("Cost checks passed.");
}
