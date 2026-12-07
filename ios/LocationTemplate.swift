import Foundation

/**
 The `{token}` substitution engine behind `locationTemplate` / `geofenceTemplate`.

 Pure and platform-free (no CoreLocation), so the fiddly part — token resolution
 and JSON-literal encoding — is testable on its own. Twin of `LocationTemplate.kt`;
 keep them behaving identically.

 A token is `{dotted.path}`, resolved against the dictionary produced by
 `Serialization.locationDictionary` (e.g. `{coords.latitude}`, `{activity.type}`,
 `{timestamp}`, `{uuid}`). Each token is replaced by the JSON literal of the value
 it resolves to; an unknown path becomes `null`. The template author supplies the
 surrounding JSON punctuation — the caller falls back to the canonical shape if
 the substituted string does not parse as JSON.
 */
enum LocationTemplate {

  private static let token = try! NSRegularExpression(pattern: "\\{([A-Za-z0-9_.]+)}")

  /// Substitute every `{token}` in `template` from `data`.
  static func apply(_ template: String, _ data: [String: Any]) -> String {
    let full = NSRange(template.startIndex..., in: template)
    var result = ""
    var cursor = template.startIndex
    for match in token.matches(in: template, range: full) {
      guard let whole = Range(match.range, in: template),
            let pathRange = Range(match.range(at: 1), in: template)
      else { continue }
      result += template[cursor..<whole.lowerBound]
      result += jsonLiteral(resolve(data, String(template[pathRange])))
      cursor = whole.upperBound
    }
    result += template[cursor...]
    return result
  }

  /// Walk a dotted path into the nested dictionary; nil if any step is missing.
  private static func resolve(_ data: [String: Any], _ path: String) -> Any? {
    var current: Any? = data
    for part in path.split(separator: ".") {
      guard let dict = current as? [String: Any] else { return nil }
      current = dict[String(part)]
      if current == nil { return nil }
    }
    return current
  }

  /// The value as a JSON literal fragment (number/bool bare, string quoted).
  private static func jsonLiteral(_ value: Any?) -> String {
    let v = value ?? NSNull()
    guard let data = try? JSONSerialization.data(withJSONObject: v, options: .fragmentsAllowed),
          let str = String(data: data, encoding: .utf8)
    else { return "null" }
    return str
  }
}
