import Foundation

/**
 The pure decision layer behind the `authorization` config (JWT + auto-refresh).
 Twin of `Authorization.kt`; keep them behaving identically. The HTTP refresh
 call that uses these pieces lives in the sync layer (`SyncService`).

 Operates on plain dictionaries rather than JSON, so the caller owns parsing.
 */
enum Authorization {

  struct Tokens {
    let accessToken: String?
    let refreshToken: String?
    let expires: Int64?
  }

  /// Whether the access token is expired (or within `skewMillis` of it).
  /// `expiresSeconds <= 0` means "unknown" and is never treated as expired.
  static func isExpired(expiresSeconds: Int64, nowMillis: Int64, skewMillis: Int64 = 60_000) -> Bool {
    if expiresSeconds <= 0 { return false }
    return nowMillis + skewMillis >= expiresSeconds * 1000
  }

  /// The `Authorization` header value. Blank or "JWT" strategy both map to the
  /// "Bearer" scheme; any other value is used verbatim.
  static func headerValue(strategy: String, accessToken: String) -> String {
    let scheme =
      (strategy.isEmpty || strategy.caseInsensitiveCompare("JWT") == .orderedSame)
      ? "Bearer" : strategy
    return "\(scheme) \(accessToken)"
  }

  /// The refresh body: `payload` with `{accessToken}` / `{refreshToken}`
  /// substituted in any string value (nested dicts/arrays walked). A nil token
  /// substitutes an empty string.
  static func refreshBody(
    _ payload: [String: Any], accessToken: String?, refreshToken: String?
  ) -> [String: Any] {
    payload.mapValues { substitute($0, accessToken, refreshToken) }
  }

  private static func substitute(_ value: Any, _ access: String?, _ refresh: String?) -> Any {
    switch value {
    case let s as String:
      return s
        .replacingOccurrences(of: "{accessToken}", with: access ?? "")
        .replacingOccurrences(of: "{refreshToken}", with: refresh ?? "")
    case let m as [String: Any]:
      return m.mapValues { substitute($0, access, refresh) }
    case let l as [Any]:
      return l.map { substitute($0, access, refresh) }
    default:
      return value
    }
  }

  /// Pull new tokens from a parsed refresh response, trying common field names.
  /// `expires_in` (seconds-from-now) resolves against `nowMillis`.
  static func extractTokens(_ response: [String: Any], nowMillis: Int64) -> Tokens {
    let access = firstString(response, "access_token", "accessToken", "token")
    let refresh = firstString(response, "refresh_token", "refreshToken")
    let expires =
      firstLong(response, "expires", "expires_at", "exp")
      ?? firstLong(response, "expires_in").map { nowMillis / 1000 + $0 }
    return Tokens(accessToken: access, refreshToken: refresh, expires: expires)
  }

  private static func firstString(_ map: [String: Any], _ keys: String...) -> String? {
    for key in keys {
      if let s = map[key] as? String, !s.isEmpty { return s }
    }
    return nil
  }

  private static func firstLong(_ map: [String: Any], _ keys: String...) -> Int64? {
    for key in keys {
      if let n = map[key] as? NSNumber { return n.int64Value }
    }
    return nil
  }
}
