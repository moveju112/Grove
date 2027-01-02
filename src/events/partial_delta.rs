//! 중간 응답의 변경분. 답변 전체를 매번 다시 보내면 전송량이 답변 길이의 제곱으로 늘어난다.
//! 한 연결 안에서만 쓴다: 연결마다 처음과 `null` 뒤에는 전체 snapshot을 보내고, 그다음부터 직전에 보낸 값과의 차이를 보낸다.
//! SSE는 순서를 지키고 빠뜨리지 않으므로 별도 번호를 두지 않는다. 적용하는 쪽은 `web/app/state/partialDelta.ts`다.

use serde_json::{Value, json};

/// 바뀐 값의 표현. `s`: 문자열 뒤에 잇기, `v`: 통째로 바꾸기, `o`·`d`: 객체의 바뀐 필드·지운 필드,
/// `n`·`i`·`p`: 배열을 앞 n개로 줄인 뒤 [위치, 변경]을 적용하고 뒤에 잇기. 같으면 `None`.
pub(crate) fn diff(old: &Value, new: &Value) -> Option<Value> {
    match (old, new) {
        (Value::String(a), Value::String(b)) => match b.strip_prefix(a.as_str()) {
            Some("") => None,
            Some(rest) if !a.is_empty() => Some(json!({ "s": rest })),
            _ => Some(json!({ "v": new })),
        },
        (Value::Object(a), Value::Object(b)) => {
            let fields: serde_json::Map<_, _> = b.iter().filter_map(|(key, value)| {
                let change = match a.get(key) { Some(old) => diff(old, value)?, None => json!({ "v": value }) };
                Some((key.clone(), change))
            }).collect();
            let removed: Vec<_> = a.keys().filter(|key| !b.contains_key(*key)).collect();
            if fields.is_empty() && removed.is_empty() { return None; }
            let mut change = json!({ "o": fields });
            if !removed.is_empty() { change["d"] = json!(removed); }
            Some(change)
        }
        (Value::Array(a), Value::Array(b)) => {
            let shared = a.len().min(b.len());
            let items: Vec<_> = (0..shared).filter_map(|index| Some(json!([index, diff(&a[index], &b[index])?]))).collect();
            if items.is_empty() && a.len() == b.len() { return None; }
            Some(json!({ "n": shared, "i": items, "p": &b[shared..] }))
        }
        _ => (old != new).then(|| json!({ "v": new })),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 웹의 `applyPartialDelta`와 같은 규칙.
    fn apply(old: &Value, change: &Value) -> Value {
        if let Some(value) = change.get("v") { return value.clone(); }
        if let Some(rest) = change.get("s") { return json!(format!("{}{}", old.as_str().unwrap(), rest.as_str().unwrap())); }
        if let Some(fields) = change.get("o") {
            let mut next = old.as_object().unwrap().clone();
            for key in change["d"].as_array().into_iter().flatten() { next.remove(key.as_str().unwrap()); }
            for (key, change) in fields.as_object().unwrap() {
                let value = apply(next.get(key).unwrap_or(&Value::Null), change);
                next.insert(key.clone(), value);
            }
            return Value::Object(next);
        }
        let mut next = old.as_array().unwrap().clone();
        next.truncate(change["n"].as_u64().unwrap() as usize);
        for item in change["i"].as_array().unwrap() {
            let index = item[0].as_u64().unwrap() as usize;
            next[index] = apply(&next[index], &item[1]);
        }
        next.extend(change["p"].as_array().unwrap().iter().cloned());
        Value::Array(next)
    }

    /// 웹 시험(`partialDelta.test.ts`)도 같은 파일을 읽어 두 구현이 어긋나지 않게 한다.
    #[test]
    fn changes_rebuild_every_shared_fixture() {
        let fixture: Value = serde_json::from_str(include_str!("../../tests/fixtures/partial_delta.json")).unwrap();
        for case in fixture.as_array().unwrap() {
            let (old, new) = (&case["old"], &case["new"]);
            let change = diff(old, new);
            assert_eq!(change, (!case["change"].is_null()).then(|| case["change"].clone()), "{}", case["name"]);
            assert_eq!(&change.map_or_else(|| old.clone(), |change| apply(old, &change)), new, "{}", case["name"]);
        }
    }

    #[test]
    fn a_growing_answer_costs_about_its_own_length() {
        let text = "한글 답변 조각 ".repeat(1_000);
        let ends: Vec<_> = text.char_indices().map(|(at, _)| at).step_by(20).collect();
        let snapshot = |end: usize| json!({ "turn_id": "t", "text": &text[..end], "response_parts": [&text[..end]], "reasoning_chars": 0 });
        let sent: usize = ends.windows(2).filter_map(|pair| diff(&snapshot(pair[0]), &snapshot(pair[1]))).map(|c| c.to_string().len()).sum();
        assert!(sent < text.len() * 5, "{sent} / {}", text.len());
    }
}
