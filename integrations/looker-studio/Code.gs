/**
 * Alugence AI Visibility connector for Looker Studio.
 * Reads tables from the Alugence REST API with a read-only key. The key is kept in the user's own properties.
 */
var cc = DataStudioApp.createCommunityConnector();
var API = "https://app.alugence.ai/api/v1";
var PAGE = 5000;
var MAX_ROWS = 200000;
// Fields a chart may add up. Everything else that is a number is averaged or left alone.
var SUMS = {
  valid_answers: 1,
  mentions: 1,
  answers_with_citations: 1,
  citations: 1,
  recommended: 1,
  judged: 1,
  position_sum: 1,
  sentiment_sum: 1,
  sentiment_n: 1,
  links: 1,
  answers: 1,
  sessions: 1,
  key_events: 1,
  purchases: 1,
  revenue: 1,
};

function getAuthType() {
  return cc.newAuthTypeResponse().setAuthType(cc.AuthType.KEY).setHelpUrl("https://app.alugence.ai/docs/looker-studio").build();
}
function setCredentials(request) {
  var key = String(request.key || "").trim();
  if (!check(key)) return { errorCode: "INVALID_CREDENTIALS" };
  PropertiesService.getUserProperties().setProperty("alugence.key", key);
  return { errorCode: "NONE" };
}
function isAuthValid() {
  return check(key_());
}
function resetAuth() {
  PropertiesService.getUserProperties().deleteProperty("alugence.key");
}
function isAdminUser() {
  return false;
}
function key_() {
  return PropertiesService.getUserProperties().getProperty("alugence.key") || "";
}
function check(key) {
  if (!key) return false;
  return UrlFetchApp.fetch(API + "/projects", { headers: { Authorization: "Bearer " + key }, muteHttpExceptions: true }).getResponseCode() === 200;
}
function call(path) {
  var r = UrlFetchApp.fetch(API + path, { headers: { Authorization: "Bearer " + key_() }, muteHttpExceptions: true });
  var body = {};
  try {
    body = JSON.parse(r.getContentText());
  } catch (e) {}
  if (r.getResponseCode() !== 200) {
    cc.newUserError()
      .setText((body.error && body.error.message) || "Alugence did not answer. Try again in a few minutes.")
      .setDebugText("Status " + r.getResponseCode())
      .throwException();
  }
  return body;
}

function getConfig() {
  var config = cc.getConfig();
  var project = config.newSelectSingle().setId("project").setName("Project");
  call("/projects").items.forEach((p) => {
    project.addOption(
      config
        .newOptionBuilder()
        .setLabel(p.name + " (" + p.domain + ")")
        .setValue(p.id),
    );
  });
  var table = config.newSelectSingle().setId("dataset").setName("Table").setHelpText("Daily results is the one to use for rates and trends.");
  [
    ["daily_metrics", "Daily results"],
    ["prompts", "Prompts"],
    ["answers", "Answers"],
    ["citations", "Links in answers"],
    ["wrong_claims", "Wrong claims"],
    ["tasks", "Tasks"],
    ["site_problems", "Website problems"],
    ["visits", "Visits by day"],
  ].forEach((t) => {
    table.addOption(config.newOptionBuilder().setLabel(t[1]).setValue(t[0]));
  });
  config.setDateRangeRequired(true);
  return config.build();
}

function load(params, from, to, offset, limit) {
  if (!params || !params.project || !params.dataset) cc.newUserError().setText("Choose a project and a table first.").throwException();
  return call("/projects/" + encodeURIComponent(params.project) + "/export?dataset=" + encodeURIComponent(params.dataset) + "&from=" + from + "&to=" + to + "&offset=" + offset + "&limit=" + limit);
}
function fieldsFor(columns) {
  var fields = cc.getFields();
  var t = cc.FieldType;
  Object.keys(columns).forEach((id) => {
    var type = columns[id];
    var name = id.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
    if (type === "number") {
      fields
        .newMetric()
        .setId(id)
        .setName(name)
        .setType(t.NUMBER)
        .setAggregation(SUMS[id] ? cc.AggregationType.SUM : cc.AggregationType.AVG);
    } else {
      fields
        .newDimension()
        .setId(id)
        .setName(name)
        .setType(type === "date" ? t.YEAR_MONTH_DAY : type === "yesno" ? t.BOOLEAN : id === "url" || id === "page" ? t.URL : t.TEXT);
    }
  });
  return fields;
}
function today() {
  return new Date().toISOString().slice(0, 10);
}
function getSchema(request) {
  return { schema: fieldsFor(load(request.configParams, today(), today(), 0, 1).columns).build() };
}
function getData(request) {
  var from = request.dateRange.startDate,
    to = request.dateRange.endDate;
  var wanted = request.fields.map((f) => f.name);
  var rows = [],
    offset = 0,
    page,
    columns;
  do {
    page = load(request.configParams, from, to, offset, PAGE);
    columns = page.columns;
    page.rows.forEach((r) => {
      rows.push({
        values: wanted.map((id) => {
          var v = r[id];
          if (v === null || v === undefined) return columns[id] === "number" ? null : "";
          return columns[id] === "date" ? String(v).replace(/-/g, "") : v;
        }),
      });
    });
    offset += PAGE;
  } while (page.more && offset < MAX_ROWS);
  if (page.more) cc.newUserError().setText("That is more than 200,000 rows. Choose fewer days.").throwException();
  return { schema: fieldsFor(columns).forIds(wanted).build(), rows: rows };
}
