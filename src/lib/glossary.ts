/** One definition per term. Tooltips, the help page and the public methodology all read from here. */
export const GLOSSARY = {
  mention_rate: { term: "Mention rate", short: "Out of all the AI answers we checked, how many named your brand.", formula: "answers that mention the brand ÷ valid answers" },
  citation_rate: {
    term: "Citation rate",
    short: "Of the answers that linked to sources, how many linked to one of your websites.",
    formula: "answers that cite an owned domain ÷ valid answers with citations",
  },
  share_of_voice: { term: "Share of voice", short: "Your mentions as a share of all mentions of you and the competitors you track.", formula: "brand mentions ÷ mentions of all tracked brands" },
  weighted_share: {
    term: "Weighted share of voice",
    short: "Share of voice where being named first counts for more than being named fifth.",
    formula: "sum of the brand's position weights ÷ sum of all tracked brands' position weights",
  },
  average_position: {
    term: "Average position",
    short: "How early you are named, compared with other tracked brands. 1 is first. Only counts answers that name you.",
    formula: "sum of positions ÷ mentions",
  },
  sentiment: { term: "Sentiment", short: "How warmly answers describe you, from -1 (negative) to 1 (positive). Each score keeps the sentence it came from.", formula: "mean of scored answers" },
  recommendation_rate: { term: "Recommendation rate", short: "How often an answer actively suggests you, not just names you.", formula: "answers that recommend the brand ÷ analysed answers" },
  accuracy_rate: { term: "Accuracy rate", short: "Of the claims we could check against your fact sheet, how many were right.", formula: "matching claims ÷ checked claims" },
  alugence_score: {
    term: "Alugence Score",
    short: "One number from 0 to 100 that blends the measures above. You can change the weights.",
    formula: "weighted average of mention, citation, position, sentiment and recommendation, each from 0 to 1, × 100",
  },
  opportunity_score: {
    term: "Opportunity score",
    short: "Which prompts are most worth working on. High demand, high value, low visibility and winnable scores highest.",
    formula: "demand × commercial value × visibility gap × ease of winning, × 100",
  },
  confidence_interval: { term: "95% interval", short: "AI answers change from run to run. The true rate is very likely between these two numbers.", formula: "Wilson score interval" },
  valid_answers: {
    term: "Valid answers",
    short: "Answers we received and could read. Failed checks are left out, and searches where Google showed no AI Overview are counted separately.",
    formula: "finished runs with an answer",
  },
  observed: { term: "Observed", short: "Measured directly: a click, a session or an order we can point to. This is a floor, because some AI apps hide where visitors came from.", formula: "" },
  declared: { term: "Declared", short: "A customer told you, by answering “How did you hear about us?”.", formula: "" },
  estimated: { term: "Estimated", short: "Worked out from a model, always shown as a range, never added to the other two.", formula: "" },
  ai_revenue_share: { term: "AI revenue share", short: "Revenue from orders that came through an AI assistant, as a share of all revenue.", formula: "AI-attributed revenue ÷ total revenue" },
  fan_out: { term: "Fan-out queries", short: "The extra searches an AI assistant runs behind the scenes to answer one question.", formula: "" },
  citation_share: { term: "Citation share", short: "How many of all the links in your answers go to one website.", formula: "citations of a domain ÷ all citations" },
  action_credits: { term: "Action credits", short: "What extras cost: on-demand checks, drafts, brand research and the assistant. Scheduled tracking never uses them.", formula: "" },
  prompt: { term: "Prompt", short: "A question a customer might ask an AI assistant. We ask it for you and record the answer.", formula: "" },
  revenue_at_risk: {
    term: "Revenue to win",
    short: "A rough range for what better visibility on a prompt could be worth.",
    formula: "demand × visibility gap × click rate × conversion rate × order value",
  },
  surface: {
    term: "Interface or API",
    short: "Interface means we read the answer a person would see in the product. API means it came from the provider's developer service, which can differ from what people see.",
    formula: "",
  },
} as const;
export type TermKey = keyof typeof GLOSSARY;
