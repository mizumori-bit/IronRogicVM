"""orders の検証・既定値補完。形式の正本は orders_schema.json、既定値は orders_default.json。"""
import copy
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))


class OrdersError(ValueError):
    def __init__(self, errors):
        self.errors = list(errors)
        super().__init__("; ".join(self.errors))


def _load(name):
    with open(os.path.join(HERE, name), encoding="utf-8") as f:
        return json.load(f)


def load_schema():
    return _load("orders_schema.json")


def default_orders():
    return _load("orders_default.json")


def _is_num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def _check(spec, val, path, errs):
    t = spec["type"]
    if t == "object":
        if not isinstance(val, dict):
            errs.append(f"{path}: オブジェクトが必要（得た型: {type(val).__name__}）")
            return None
        out = {}
        for k in val:
            if k not in spec["fields"]:
                errs.append(f"{path}.{k}: 未知の項目（使える項目: {', '.join(spec['fields'])}）")
        for k, sub in spec["fields"].items():
            if k in val:
                out[k] = _check(sub, val[k], f"{path}.{k}", errs)
            else:
                out[k] = copy.deepcopy(_default_of(sub))
        return out
    if t == "bool":
        if not isinstance(val, bool):
            errs.append(f"{path}: true/false が必要（得た値: {val!r}）")
        return val
    if t == "enum":
        if not isinstance(val, str) or val not in spec["values"]:
            errs.append(f"{path}: {val!r} は選択肢外（選択肢: {', '.join(spec['values'])}）")
        return val
    if t in ("int", "number"):
        if not _is_num(val) or (t == "int" and (isinstance(val, float) and not val.is_integer())):
            errs.append(f"{path}: {'整数' if t == 'int' else '数値'}が必要（得た値: {val!r}）")
            return val
        if val != val or val in (float("inf"), float("-inf")):
            errs.append(f"{path}: 有限の数値が必要")
            return val
        if not spec["min"] <= val <= spec["max"]:
            errs.append(f"{path}: {val} は範囲外 [{spec['min']}, {spec['max']}]")
        return int(val) if t == "int" else float(val)
    raise ValueError(f"schema type {t!r}")


def _default_of(spec):
    if spec["type"] == "object":
        return {k: _default_of(s) for k, s in spec["fields"].items()}
    return spec["default"]


def validate_orders(orders):
    """Return (ok, errors, normalized). 未指定項目は既定値で補完。"""
    errs = []
    schema = {"type": "object", "fields": load_schema()["fields"]}
    norm = _check(schema, orders, "orders", errs)
    if norm is not None and not errs:
        td = norm["target_distance"]
        if not td["min"] <= td["base"] <= td["max"]:
            errs.append(f"orders.target_distance: min <= base <= max が必要（min={td['min']}, base={td['base']}, max={td['max']}）")
    return (not errs), errs, (None if errs else norm)


def normalize_orders(orders):
    ok, errs, norm = validate_orders(default_orders() if orders is None else orders)
    if not ok:
        raise OrdersError(errs)
    return norm


def schema_view():
    """LLM向けの平らな一覧：項目パス・型・範囲・既定値・説明。"""
    rows = []

    def walk(fields, prefix):
        for k, s in fields.items():
            p = f"{prefix}{k}"
            if s["type"] == "object":
                walk(s["fields"], p + ".")
            else:
                r = {"path": p, "type": s["type"], "default": s["default"], "doc": s.get("doc", "")}
                if "min" in s:
                    r["range"] = [s["min"], s["max"]]
                if "values" in s:
                    r["values"] = s["values"]
                rows.append(r)

    sc = load_schema()
    walk(sc["fields"], "")
    return {"fields": rows, "constraints": sc.get("constraints", []), "default_orders": default_orders()}
