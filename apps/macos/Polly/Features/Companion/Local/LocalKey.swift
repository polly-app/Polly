import Foundation
import Security

/// Private Intelligence: the 32-byte key that encrypts the memory (`memory.db`). Made once, kept in
/// the login Keychain as a generic password only this app reads, and handed to the backend on the
/// native socket (`local.key`). Never written to a file or a log.
enum LocalKey {
    private static let service = "Polly Private Intelligence"
    private static let account = "memory-key"

    /// The key as lower-case hex, made the first time.
    static func hex() -> String? {
        if let data = read() { return data.map { String(format: "%02x", $0) }.joined() }
        var bytes = [UInt8](repeating: 0, count: 32)
        guard SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess else { return nil }
        let data = Data(bytes)
        guard write(data) else { return nil }
        return data.map { String(format: "%02x", $0) }.joined()
    }

    /// Removes the key (with the memory, "Delete my companion data").
    static func delete() {
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
                                    kSecAttrService as String: service,
                                    kSecAttrAccount as String: account]
        SecItemDelete(query as CFDictionary)
    }

    private static func read() -> Data? {
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
                                    kSecAttrService as String: service,
                                    kSecAttrAccount as String: account,
                                    kSecReturnData as String: true,
                                    kSecMatchLimit as String: kSecMatchLimitOne]
        var out: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &out) == errSecSuccess, let data = out as? Data, data.count == 32 else { return nil }
        return data
    }

    private static func write(_ data: Data) -> Bool {
        delete()
        let item: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
                                   kSecAttrService as String: service,
                                   kSecAttrAccount as String: account,
                                   kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
                                   kSecAttrSynchronizable as String: false,
                                   kSecValueData as String: data]
        return SecItemAdd(item as CFDictionary, nil) == errSecSuccess
    }
}
