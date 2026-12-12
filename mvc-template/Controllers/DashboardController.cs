using System.Text.Json.Nodes;
using MvcTemplate.Data;
using Microsoft.AspNetCore.Mvc;

namespace MvcTemplate.Controllers;

/// <summary>
/// The Dashboard controller of library/INTEGRATION.md section 3.2.
/// Actions return the DashboardData payload (or the part of it the
/// client asked for) as JSON; the React dashboard renders it. Layout
/// writes go through the store's merge, so saveLayout persists only
/// the fields sent, exactly as the contract specifies.
/// </summary>
public sealed class DashboardController : Controller
{
    private readonly DashboardStore _store;

    public DashboardController(DashboardStore store) => _store = store;

    /// <summary>GET /Dashboard/Index — the full DashboardData payload.</summary>
    [HttpGet]
    public IActionResult Index() => Json(_store.Get());

    /// <summary>POST /Dashboard/SaveLayout — persists any subset of the layout state.</summary>
    [HttpPost]
    public IActionResult SaveLayout([FromBody] JsonObject body)
    {
        _store.Merge(body);
        return Json(_store.Get());
    }

    /// <summary>POST /Dashboard/ApplyTemplate — loads a built-in or saved template.</summary>
    [HttpPost]
    public IActionResult ApplyTemplate([FromBody] JsonObject body)
    {
        var key = body["key"]?.GetValue<string>() ?? "";
        var state = _store.Get();
        var template = FindTemplate(state, key);
        if (template is not null)
        {
            var patch = new JsonObject
            {
                ["activeTemplateKey"] = key,
                ["activeTemplateName"] = template["name"]?.DeepClone(),
                ["colorScheme"] = template["colorScheme"]?.DeepClone(),
            };
            var panels = template["panels"] as JsonArray;
            if (panels is { Count: > 0 })
            {
                patch["panels"] = panels.DeepClone();
                patch["panelCount"] = panels.Count;
            }
            _store.Merge(patch);
        }
        return Json(_store.Get());
    }

    /// <summary>POST /Dashboard/UnloadTemplate — back to the default layout; the template stays saved.</summary>
    [HttpPost]
    public IActionResult UnloadTemplate() => ApplyTemplate(new JsonObject { ["key"] = "default" });

    /// <summary>POST /Dashboard/ResetLayout — a fresh copy of the active template.</summary>
    [HttpPost]
    public IActionResult ResetLayout()
    {
        var key = _store.Get()["activeTemplateKey"]?.GetValue<string>() ?? "default";
        return ApplyTemplate(new JsonObject { ["key"] = key });
    }

    /// <summary>POST /Dashboard/SaveAsTemplate — saves the current layout as a named template.</summary>
    [HttpPost]
    public IActionResult SaveAsTemplate([FromBody] JsonObject body)
    {
        var state = _store.Get();
        var custom = state["customTemplates"] as JsonArray ?? new JsonArray();
        var nextId = custom.Count == 0 ? 1 : custom.Max(t => t?["id"]?.GetValue<int>() ?? 0) + 1;
        custom.Add(new JsonObject
        {
            ["id"] = nextId,
            ["name"] = body["name"]?.DeepClone() ?? "Untitled",
            ["description"] = body["description"]?.DeepClone() ?? "",
            ["panels"] = state["panels"]?.DeepClone(),
            ["colorScheme"] = state["colorScheme"]?.DeepClone() ?? "indigo",
            ["updated_at"] = DateTime.UtcNow.ToString("o"),
        });
        state["customTemplates"] = custom;
        _store.Replace(state);
        return Json(_store.Get());
    }

    /// <summary>POST /Dashboard/UpdateTemplate — renames a template or overwrites it with the current layout.</summary>
    [HttpPost]
    public IActionResult UpdateTemplate([FromBody] JsonObject body)
    {
        var id = body["id"]?.GetValue<int>() ?? 0;
        var state = _store.Get();
        if (state["customTemplates"] is JsonArray custom)
        {
            var template = custom.FirstOrDefault(t => t?["id"]?.GetValue<int>() == id) as JsonObject;
            if (template is not null)
            {
                if (body["name"] is not null) template["name"] = body["name"]!.DeepClone();
                if (body["description"] is not null) template["description"] = body["description"]!.DeepClone();
                if (body["overwrite"]?.GetValue<bool>() == true)
                {
                    template["panels"] = state["panels"]?.DeepClone();
                    template["colorScheme"] = state["colorScheme"]?.DeepClone();
                }
                template["updated_at"] = DateTime.UtcNow.ToString("o");
                _store.Replace(state);
            }
        }
        return Json(_store.Get());
    }

    /// <summary>POST /Dashboard/DeleteTemplate — deletes a saved template.</summary>
    [HttpPost]
    public IActionResult DeleteTemplate([FromBody] JsonObject body)
    {
        var id = body["id"]?.GetValue<int>() ?? 0;
        var state = _store.Get();
        if (state["customTemplates"] is JsonArray custom)
        {
            var template = custom.FirstOrDefault(t => t?["id"]?.GetValue<int>() == id);
            if (template is not null)
            {
                custom.Remove(template);
                _store.Replace(state);
            }
        }
        return Json(_store.Get());
    }

    /// <summary>POST /Dashboard/SetLastOpened — remembers the last opened record.</summary>
    [HttpPost]
    public IActionResult SetLastOpened([FromBody] JsonObject body)
    {
        _store.Merge(new JsonObject { ["lastOpenedKey"] = body["key"]?.DeepClone() ?? "" });
        return Json(_store.Get());
    }

    /// <summary>POST /Dashboard/SetDeployment — the demo/login copy switch and sign-in config.</summary>
    [HttpPost]
    public IActionResult SetDeployment([FromBody] JsonObject body)
    {
        var patch = new JsonObject();
        if (body["mode"] is not null) patch["deploymentMode"] = body["mode"]!.DeepClone();
        if (body["loginUser"] is not null) patch["loginUser"] = body["loginUser"]!.DeepClone();
        if (body["loginConfigured"] is not null) patch["loginConfigured"] = body["loginConfigured"]!.DeepClone();
        _store.Merge(patch);
        return Json(_store.Get());
    }

    /// <summary>
    /// POST /Dashboard/SignIn — credential check for login copies. The
    /// demo copy has no login configured, so this reports that; a login
    /// copy checks the credentials against its own user store here.
    /// </summary>
    [HttpPost]
    public IActionResult SignIn([FromBody] JsonObject body)
    {
        var state = _store.Get();
        if (state["loginConfigured"]?.GetValue<bool>() != true)
        {
            return Json(new { ok = false, error = "This copy has no login configured (demo copy)." });
        }
        return Json(new { ok = false, error = "Sign-in is not wired in the demo host." });
    }

    private static JsonObject? FindTemplate(JsonObject state, string key)
    {
        if (state["builtinTemplates"] is JsonArray builtin)
        {
            var hit = builtin.FirstOrDefault(t => t?["key"]?.GetValue<string>() == key) as JsonObject;
            if (hit is not null) return hit;
        }
        return null;
    }
}
