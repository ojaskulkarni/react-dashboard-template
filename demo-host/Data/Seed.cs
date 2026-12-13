using System.Text.Json.Nodes;

namespace DemoHost.Data;

/// <summary>
/// First-run demo data for the demo copy (demo tables only, no login).
/// The shape is the DashboardData payload of library/src/types.ts:
/// master records with their linked records underneath, transactions
/// (subsidiary detail lines), the activity log, the built-in templates,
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
        },
        {
          "key": "desktop-start",
          "name": "Desktop — Start",
          "description": "The main dashboard: the Data Tree docked on the left as a thin menu, the desktop on the right opening on a row of four charts — records per master, transaction amounts, transactions by status, and activity over time — each clickable through to its records, with the Query View panel below. Hide the Data Tree or any panel and reopen it from the View menu.",
          "panelCount": 5,
          "colorScheme": "indigo",
          "panels": [
            {
              "id": "ds-pie-masters",
              "type": "pie",
              "title": "Records by master",
              "body": "Linked records + transactions per master record, computed live. Click a slice to open the master record.",
              "metric": "",
              "accent": "indigo",
              "entity": "master",
              "span": 1,
              "height": "normal",
              "visible": true,
              "values": [],
              "progressValue": 0,
              "items": [],
              "masterItems": [],
              "rows": [],
              "segments": [],
              "entries": [],
              "querySpec": null
            },
            {
              "id": "ds-chart-transactions",
              "type": "chart",
              "title": "Transaction amounts",
              "body": "One bar per transaction, from the amount on each record. Click a bar to open the transaction.",
              "metric": "",
              "accent": "teal",
              "entity": "transactions",
              "span": 1,
              "height": "normal",
              "visible": true,
              "values": [],
              "progressValue": 0,
              "items": [],
              "masterItems": [],
              "rows": [],
              "segments": [],
              "entries": [],
              "querySpec": null
            },
            {
              "id": "ds-pie-status",
              "type": "pie",
              "title": "Transactions by status",
              "body": "Transactions grouped by their status. Click a slice to open the record behind it.",
              "metric": "",
              "accent": "amber",
              "entity": "transactions",
              "span": 1,
              "height": "normal",
              "visible": true,
              "values": [],
              "progressValue": 0,
              "items": [],
              "masterItems": [],
              "rows": [],
              "segments": [],
              "entries": [],
              "querySpec": null
            },
            {
              "id": "ds-chart-activity",
              "type": "chart",
              "title": "Activity over time",
              "body": "Activity entries grouped by when they happened. Click a bar to open the entry.",
              "metric": "",
              "accent": "rose",
              "entity": "activity",
              "span": 1,
              "height": "normal",
              "visible": true,
              "values": [],
              "progressValue": 0,
              "items": [],
              "masterItems": [],
              "rows": [],
              "segments": [],
              "entries": [],
              "querySpec": null
            },
            {
              "id": "ds-query",
              "type": "query",
              "title": "Query View",
              "body": "The Query View — a panel of its own on the desktop. Search any declared table here and open records from the results; their forms open on the desktop.",
              "metric": "",
              "accent": "teal",
              "entity": "none",
              "span": 2,
              "height": "normal",
              "visible": true,
              "values": [],
              "progressValue": 0,
              "items": [],
              "masterItems": [],
              "rows": [],
              "segments": [],
              "entries": [],
              "querySpec": {
                "entity": "master",
                "text": "",
                "field": "",
                "createdDaysAgo": null,
                "view": "list",
                "group": "",
                "sqlView": "",
                "related": "",
                "savedView": "",
                "conditions": []
              }
            }
          ]
        },
        {
          "key": "desktop-overview",
          "name": "Desktop Overview",
          "description": "The base layout: four panels in four boxes on the desktop — master data top-left, the breakdown top-right, transaction / subsidiary detail bottom-left, and the activity log bottom-right.",
          "panelCount": 4,
          "colorScheme": "indigo",
          "panels": [
            {
              "id": "ov-master",
              "type": "master",
              "title": "Master Data & Linked Records",
              "body": "Everything the API returns, in one place: master records first, each with its linked records underneath. Edit this panel to rename the groups for your own data.",
              "metric": "",
              "accent": "indigo",
              "entity": "master",
              "span": 1,
              "height": "normal",
              "visible": true,
              "values": [],
              "progressValue": 0,
              "items": [],
              "masterItems": [
                {
                  "name": "Master: Clients",
                  "meta": "Primary table · from API",
                  "linked": [
                    "Linked: Contacts",
                    "Linked: Addresses",
                    "Linked: Tags"
                  ]
                },
                {
                  "name": "Master: Products",
                  "meta": "Primary table · from API",
                  "linked": [
                    "Linked: Variants / SKUs",
                    "Linked: Categories",
                    "Linked: Suppliers"
                  ]
                },
                {
                  "name": "Master: Projects",
                  "meta": "Primary table · from API",
                  "linked": [
                    "Linked: Tasks",
                    "Linked: Files",
                    "Linked: Members"
                  ]
                }
              ],
              "rows": [],
              "segments": [],
              "entries": [],
              "querySpec": null
            },
            {
              "id": "ov-pie",
              "type": "pie",
              "title": "Breakdown",
              "body": "Linked records + transactions per master record, computed live from the API data.",
              "metric": "",
              "accent": "amber",
              "entity": "master",
              "span": 1,
              "height": "normal",
              "visible": true,
              "values": [],
              "progressValue": 0,
              "items": [],
              "masterItems": [],
              "rows": [],
              "segments": [
                {
                  "label": "Category A",
                  "value": 40
                },
                {
                  "label": "Category B",
                  "value": 30
                },
                {
                  "label": "Category C",
                  "value": 20
                },
                {
                  "label": "Category D",
                  "value": 10
                }
              ],
              "entries": [],
              "querySpec": null
            },
            {
              "id": "ov-transactions",
              "type": "transactions",
              "title": "Transactions · Subsidiary Detail",
              "body": "Ledger-style detail lines that sit under the master data. Replace these sample lines with your own entries.",
              "metric": "",
              "accent": "teal",
              "entity": "transactions",
              "span": 1,
              "height": "normal",
              "visible": true,
              "values": [],
              "progressValue": 0,
              "items": [],
              "masterItems": [],
              "rows": [
                {
                  "date": "Entry 01",
                  "label": "Subsidiary line — opening entry",
                  "amount": "0.00",
                  "status": "Sample"
                },
                {
                  "date": "Entry 02",
                  "label": "Subsidiary line — linked to Master: Clients",
                  "amount": "0.00",
                  "status": "Sample"
                },
                {
                  "date": "Entry 03",
                  "label": "Subsidiary line — linked to Master: Products",
                  "amount": "0.00",
                  "status": "Sample"
                },
                {
                  "date": "Entry 04",
                  "label": "Subsidiary line — adjustment",
                  "amount": "0.00",
                  "status": "Sample"
                }
              ],
              "segments": [],
              "entries": [],
              "querySpec": null
            },
            {
              "id": "ov-activity",
              "type": "activity",
              "title": "Activity Log",
              "body": "",
              "metric": "",
              "accent": "rose",
              "entity": "activity",
              "span": 1,
              "height": "normal",
              "visible": true,
              "values": [],
              "progressValue": 0,
              "items": [],
              "masterItems": [],
              "rows": [],
              "segments": [],
              "entries": [
                {
                  "time": "Start",
                  "text": "Dashboard created from the template"
                },
                {
                  "time": "Next",
                  "text": "Connect your data or edit the panels to make it yours"
                },
                {
                  "time": "Tip",
                  "text": "Open Settings to switch templates or change how many panels show"
                }
              ],
              "querySpec": null
            }
          ]
        },
        {
          "key": "compact-pair",
          "name": "Compact Pair",
          "description": "Just two sections: the master + linked data panel and the activity log beside it.",
          "panelCount": 2,
          "colorScheme": "teal",
          "panels": [
            {
              "id": "cp-master",
              "type": "master",
              "title": "Master Data & Linked Records",
              "body": "Everything the API returns, in one place: master records first, each with its linked records underneath. Edit this panel to rename the groups for your own data.",
              "metric": "",
              "accent": "indigo",
              "entity": "master",
              "span": 2,
              "height": "normal",
              "visible": true,
              "values": [],
              "progressValue": 0,
              "items": [],
              "masterItems": [
                {
                  "name": "Master: Clients",
                  "meta": "Primary table · from API",
                  "linked": [
                    "Linked: Contacts",
                    "Linked: Addresses",
                    "Linked: Tags"
                  ]
                },
                {
                  "name": "Master: Products",
                  "meta": "Primary table · from API",
                  "linked": [
                    "Linked: Variants / SKUs",
                    "Linked: Categories",
                    "Linked: Suppliers"
                  ]
                },
                {
                  "name": "Master: Projects",
                  "meta": "Primary table · from API",
                  "linked": [
                    "Linked: Tasks",
                    "Linked: Files",
                    "Linked: Members"
                  ]
                }
              ],
              "rows": [],
              "segments": [],
              "entries": [],
              "querySpec": null
            },
            {
              "id": "cp-activity",
              "type": "activity",
              "title": "Activity Log",
              "body": "",
              "metric": "",
              "accent": "rose",
              "entity": "activity",
              "span": 1,
              "height": "normal",
              "visible": true,
              "values": [],
              "progressValue": 0,
              "items": [],
              "masterItems": [],
              "rows": [],
              "segments": [],
              "entries": [
                {
                  "time": "Start",
                  "text": "Dashboard created from the template"
                },
                {
                  "time": "Next",
                  "text": "Connect your data or edit the panels to make it yours"
                },
                {
                  "time": "Tip",
                  "text": "Open Settings to switch templates or change how many panels show"
                }
              ],
              "querySpec": null
            }
          ]
        },
        {
          "key": "full-board",
          "name": "Full Board · Six Panels",
          "description": "The full six-section board: master + linked data, pie breakdown, bar chart, transactions, activity log, and a progress panel.",
          "panelCount": 6,
          "colorScheme": "rose",
          "panels": [
            {
              "id": "fb-master",
              "type": "master",
              "title": "Master Data & Linked Records",
              "body": "Everything the API returns, in one place: master records first, each with its linked records underneath. Edit this panel to rename the groups for your own data.",
              "metric": "",
              "accent": "indigo",
              "entity": "master",
              "span": 2,
              "height": "normal",
              "visible": true,
              "values": [],
              "progressValue": 0,
              "items": [],
              "masterItems": [
                {
                  "name": "Master: Clients",
                  "meta": "Primary table · from API",
                  "linked": [
                    "Linked: Contacts",
                    "Linked: Addresses",
                    "Linked: Tags"
                  ]
                },
                {
                  "name": "Master: Products",
                  "meta": "Primary table · from API",
                  "linked": [
                    "Linked: Variants / SKUs",
                    "Linked: Categories",
                    "Linked: Suppliers"
                  ]
                },
                {
                  "name": "Master: Projects",
                  "meta": "Primary table · from API",
                  "linked": [
                    "Linked: Tasks",
                    "Linked: Files",
                    "Linked: Members"
                  ]
                }
              ],
              "rows": [],
              "segments": [],
              "entries": [],
              "querySpec": null
            },
            {
              "id": "fb-pie",
              "type": "pie",
              "title": "Breakdown",
              "body": "Linked records + transactions per master record, computed live from the API data.",
              "metric": "",
              "accent": "amber",
              "entity": "master",
              "span": 1,
              "height": "normal",
              "visible": true,
              "values": [],
              "progressValue": 0,
              "items": [],
              "masterItems": [],
              "rows": [],
              "segments": [
                {
                  "label": "Category A",
                  "value": 40
                },
                {
                  "label": "Category B",
                  "value": 30
                },
                {
                  "label": "Category C",
                  "value": 20
                },
                {
                  "label": "Category D",
                  "value": 10
                }
              ],
              "entries": [],
              "querySpec": null
            },
            {
              "id": "fb-chart",
              "type": "chart",
              "title": "Trend",
              "body": "One bar per transaction, from the amount on each API record.",
              "metric": "",
              "accent": "teal",
              "entity": "transactions",
              "span": 1,
              "height": "normal",
              "visible": true,
              "values": [
                32,
                48,
                41,
                63,
                55,
                72,
                66,
                84
              ],
              "progressValue": 0,
              "items": [],
              "masterItems": [],
              "rows": [],
              "segments": [],
              "entries": [],
              "querySpec": null
            },
            {
              "id": "fb-transactions",
              "type": "transactions",
              "title": "Transactions · Subsidiary Detail",
              "body": "Ledger-style detail lines that sit under the master data. Replace these sample lines with your own entries.",
              "metric": "",
              "accent": "teal",
              "entity": "transactions",
              "span": 2,
              "height": "normal",
              "visible": true,
              "values": [],
              "progressValue": 0,
              "items": [],
              "masterItems": [],
              "rows": [
                {
                  "date": "Entry 01",
                  "label": "Subsidiary line — opening entry",
                  "amount": "0.00",
                  "status": "Sample"
                },
                {
                  "date": "Entry 02",
                  "label": "Subsidiary line — linked to Master: Clients",
                  "amount": "0.00",
                  "status": "Sample"
                },
                {
                  "date": "Entry 03",
                  "label": "Subsidiary line — linked to Master: Products",
                  "amount": "0.00",
                  "status": "Sample"
                },
                {
                  "date": "Entry 04",
                  "label": "Subsidiary line — adjustment",
                  "amount": "0.00",
                  "status": "Sample"
                }
              ],
              "segments": [],
              "entries": [],
              "querySpec": null
            },
            {
              "id": "fb-activity",
              "type": "activity",
              "title": "Activity Log",
              "body": "",
              "metric": "",
              "accent": "rose",
              "entity": "activity",
              "span": 1,
              "height": "normal",
              "visible": true,
              "values": [],
              "progressValue": 0,
              "items": [],
              "masterItems": [],
              "rows": [],
              "segments": [],
              "entries": [
                {
                  "time": "Start",
                  "text": "Dashboard created from the template"
                },
                {
                  "time": "Next",
                  "text": "Connect your data or edit the panels to make it yours"
                },
                {
                  "time": "Tip",
                  "text": "Open Settings to switch templates or change how many panels show"
                }
              ],
              "querySpec": null
            },
            {
              "id": "fb-progress",
              "type": "progress",
              "title": "Completion",
              "body": "How far along the current goal or period is.",
              "metric": "",
              "accent": "indigo",
              "entity": "none",
              "span": 1,
              "height": "normal",
              "visible": true,
              "values": [],
              "progressValue": 62,
              "items": [],
              "masterItems": [],
              "rows": [],
              "segments": [],
              "entries": [],
              "querySpec": null
            }
          ]
        },
        {
          "key": "blank-canvas",
          "name": "Blank Canvas",
          "description": "One starter panel. Add the rest from the panel library and make it your own.",
          "panelCount": 2,
          "colorScheme": "slate",
          "panels": [
            {
              "id": "bc-start",
              "type": "text",
              "title": "Start here",
              "body": "This is your canvas. Turn on Customize to edit this panel, add more from the library, then save the layout as your own template in Settings.",
              "metric": "",
              "accent": "slate",
              "entity": "none",
              "span": 2,
              "height": "normal",
              "visible": true,
              "values": [],
              "progressValue": 0,
              "items": [],
              "masterItems": [],
              "rows": [],
              "segments": [],
              "entries": [],
              "querySpec": null
            }
          ]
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
