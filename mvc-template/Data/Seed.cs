using System.Text.Json.Nodes;

namespace MvcTemplate.Data;

/// <summary>
/// First-run demo data for the demo copy (demo tables only, no login).
/// The shape is the DashboardData payload of library/src/types.ts:
/// master records with their linked records underneath, transactions
/// (subsidiary detail lines), the activity log, one built-in template,
/// and the default layout state. Dates are staggered across the week
/// so created-date queries (INTEGRATION.md section 6a) have something
/// to find.
/// </summary>
public static class Seed
{
    public static JsonObject Create()
    {
        return JsonNode.Parse(Json) as JsonObject ?? new JsonObject();
    }

    private const string Json = """
    {
      "activeTemplateKey": "default",
      "activeTemplateName": "Default",
      "panels": [
        {
          "id": "panel-master", "type": "master", "title": "Master Records",
          "body": "", "metric": "", "accent": "indigo", "entity": "master",
          "span": 2, "height": "tall", "visible": true,
          "values": [], "progressValue": 0, "items": [],
          "masterItems": [
            { "name": "Acme Coffee Roasters", "meta": "Food & Beverage", "linked": ["Wholesale beans order", "Equipment lease"] },
            { "name": "Bright Path Tutoring", "meta": "Education", "linked": ["Fall enrollment"] },
            { "name": "Cedar & Stone Landscaping", "meta": "Home Services", "linked": ["Spring cleanup contract"] },
            { "name": "Northwind Bike Repair", "meta": "Retail", "linked": ["Parts inventory"] },
            { "name": "Harbor Light Yoga", "meta": "Health & Fitness", "linked": ["Studio membership drive"] },
            { "name": "Maple Street Bakery", "meta": "Food & Beverage", "linked": ["Holiday catering"] }
          ],
          "rows": [], "segments": [], "entries": [], "querySpec": null
        },
        {
          "id": "panel-transactions", "type": "transactions", "title": "Transactions",
          "body": "", "metric": "", "accent": "indigo", "entity": "transactions",
          "span": 1, "height": "normal", "visible": true,
          "values": [], "progressValue": 0, "items": [], "masterItems": [],
          "rows": [
            { "date": "Dec 11", "label": "Holiday catering deposit", "amount": "$850.00", "status": "Posted" },
            { "date": "Dec 10", "label": "Studio membership drive", "amount": "$420.00", "status": "Posted" },
            { "date": "Dec 9", "label": "Parts inventory restock", "amount": "$1,175.50", "status": "Posted" },
            { "date": "Dec 8", "label": "Spring cleanup contract", "amount": "$2,300.00", "status": "Pending" }
          ],
          "segments": [], "entries": [], "querySpec": null
        },
        {
          "id": "panel-pie", "type": "pie", "title": "Masters by Type",
          "body": "", "metric": "", "accent": "indigo", "entity": "none",
          "span": 1, "height": "normal", "visible": true,
          "values": [], "progressValue": 0, "items": [], "masterItems": [], "rows": [],
          "segments": [
            { "label": "Food & Beverage", "value": 2 },
            { "label": "Education", "value": 1 },
            { "label": "Home Services", "value": 1 },
            { "label": "Retail", "value": 1 },
            { "label": "Health & Fitness", "value": 1 }
          ],
          "entries": [], "querySpec": null
        },
        {
          "id": "panel-activity", "type": "activity", "title": "Activity",
          "body": "", "metric": "", "accent": "indigo", "entity": "activity",
          "span": 1, "height": "normal", "visible": true,
          "values": [], "progressValue": 0, "items": [], "masterItems": [], "rows": [], "segments": [],
          "entries": [
            { "time": "9:12 AM", "text": "Maple Street Bakery added" },
            { "time": "10:03 AM", "text": "Holiday catering deposit posted" },
            { "time": "11:47 AM", "text": "Harbor Light Yoga added" }
          ],
          "querySpec": null
        }
      ],
      "density": "comfortable",
      "panelCount": 4,
      "updatedAt": "2026-12-11T15:00:00.000Z",
      "builtinTemplates": [
        {
          "key": "default", "name": "Default",
          "description": "The standard four-panel dashboard.",
          "panelCount": 4, "colorScheme": "indigo", "panels": []
        }
      ],
      "customTemplates": [],
      "masterRecords": [
        { "id": 1, "name": "Acme Coffee Roasters", "meta": "Food & Beverage", "detail": "Wholesale and retail coffee, Columbus.", "linked": [ { "id": 1, "label": "Wholesale beans order", "detail": "Monthly wholesale order." }, { "id": 2, "label": "Equipment lease", "detail": "Espresso machine lease." } ], "createdAt": "2026-12-06T14:00:00.000Z" },
        { "id": 2, "name": "Bright Path Tutoring", "meta": "Education", "detail": "K-12 tutoring center.", "linked": [ { "id": 3, "label": "Fall enrollment", "detail": "Fall term enrollment list." } ], "createdAt": "2026-12-07T14:00:00.000Z" },
        { "id": 3, "name": "Cedar & Stone Landscaping", "meta": "Home Services", "detail": "Landscaping and seasonal cleanup.", "linked": [ { "id": 4, "label": "Spring cleanup contract", "detail": "Annual spring cleanup contract." } ], "createdAt": "2026-12-08T14:00:00.000Z" },
        { "id": 4, "name": "Northwind Bike Repair", "meta": "Retail", "detail": "Bike sales and repair shop.", "linked": [ { "id": 5, "label": "Parts inventory", "detail": "Parts stock list." } ], "createdAt": "2026-12-09T14:00:00.000Z" },
        { "id": 5, "name": "Harbor Light Yoga", "meta": "Health & Fitness", "detail": "Yoga studio.", "linked": [ { "id": 6, "label": "Studio membership drive", "detail": "New-year membership drive." } ], "createdAt": "2026-12-10T14:00:00.000Z" },
        { "id": 6, "name": "Maple Street Bakery", "meta": "Food & Beverage", "detail": "Bakery and catering.", "linked": [ { "id": 7, "label": "Holiday catering", "detail": "Holiday catering orders." } ], "createdAt": "2026-12-11T14:00:00.000Z" }
      ],
      "transactions": [
        { "id": 1, "masterId": 3, "dateLabel": "Dec 8", "label": "Spring cleanup contract", "amount": "$2,300.00", "status": "Pending", "detail": "Contract signed, deposit pending.", "createdAt": "2026-12-08T15:00:00.000Z" },
        { "id": 2, "masterId": 4, "dateLabel": "Dec 9", "label": "Parts inventory restock", "amount": "$1,175.50", "status": "Posted", "detail": "Winter parts restock.", "createdAt": "2026-12-09T15:00:00.000Z" },
        { "id": 3, "masterId": 5, "dateLabel": "Dec 10", "label": "Studio membership drive", "amount": "$420.00", "status": "Posted", "detail": "Drive pre-sales.", "createdAt": "2026-12-10T15:00:00.000Z" },
        { "id": 4, "masterId": 6, "dateLabel": "Dec 11", "label": "Holiday catering deposit", "amount": "$850.00", "status": "Posted", "detail": "Deposit received.", "createdAt": "2026-12-11T15:00:00.000Z" }
      ],
      "activity": [
        { "id": 1, "timeLabel": "9:12 AM", "text": "Maple Street Bakery added", "detail": "Master record created.", "createdAt": "2026-12-11T14:12:00.000Z" },
        { "id": 2, "timeLabel": "10:03 AM", "text": "Holiday catering deposit posted", "detail": "Transaction posted to Maple Street Bakery.", "createdAt": "2026-12-11T15:03:00.000Z" },
        { "id": 3, "timeLabel": "11:47 AM", "text": "Harbor Light Yoga added", "detail": "Master record created.", "createdAt": "2026-12-10T16:47:00.000Z" }
      ],
      "lastOpenedKey": "",
      "serviceBase": "",
      "colorScheme": "indigo",
      "layoutMode": "docked",
      "entityClickTarget": "layout",
      "dataTreeOpen": true,
      "dataTreeState": { "maximized": false, "openSections": ["master", "transactions", "activity"], "openMasters": null },
      "maximizedPanelId": "",
      "workspaceState": { "windows": [], "maximizedWindowId": "" },
      "entityGroups": { "groups": [], "assignments": {}, "users": [ { "username": "owner", "role": "Admin" } ] },
      "layoutFilter": "",
      "deploymentMode": "demo",
      "loginUser": "",
      "loginConfigured": false
    }
    """;
}
