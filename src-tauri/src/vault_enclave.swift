import Foundation
import CryptoKit
import LocalAuthentication
import Security

// Portlane's device-bound key agreement design, with Mailane-specific domain separation.
private struct Record: Codable {
    let version: Int
    let privateKey: Data
    let ephemeralPublicKey: Data
    let wrappedKey: Data
}
private func aad(_ id: String) -> Data { Data("Mailane/vault/biometric/v1/\(id)".utf8) }
private func wrappingKey(_ shared: SharedSecret, _ id: String) -> SymmetricKey {
    shared.hkdfDerivedSymmetricKey(using: SHA256.self, salt: Data("Mailane biometric v1".utf8), sharedInfo: aad(id), outputByteCount: 32)
}
private func context(_ reason: String) -> LAContext {
    let c = LAContext()
    c.localizedReason = reason
    c.localizedFallbackTitle = ""
    c.touchIDAuthenticationAllowableReuseDuration = 0
    return c
}
private func status(_ error: Error) -> Int32 {
    let e = error as NSError
    if e.domain == LAError.errorDomain {
        if [LAError.Code.userCancel.rawValue, LAError.Code.appCancel.rawValue, LAError.Code.systemCancel.rawValue].contains(e.code) { return -128 }
        if [LAError.Code.biometryNotAvailable.rawValue, LAError.Code.biometryNotEnrolled.rawValue, LAError.Code.biometryLockout.rawValue].contains(e.code) { return -25291 }
    }
    if e.domain == NSOSStatusErrorDomain, let code = Int32(exactly: e.code) { return code }
    return -25293
}
@_cdecl("mailane_enclave_status") public func availability() -> Int32 {
    guard SecureEnclave.isAvailable else { return -25291 }
    let c = LAContext(); defer { c.invalidate() }
    return c.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil) && c.biometryType == .touchID ? 0 : -25291
}
@_cdecl("mailane_enclave_wrap") public func wrap(_ identifier: UnsafePointer<CChar>, _ raw: UnsafePointer<UInt8>, _ output: UnsafeMutablePointer<UInt8>, _ capacity: Int, _ written: UnsafeMutablePointer<Int>) -> Int32 {
    written.pointee = 0
    guard availability() == 0 else { return -25291 }
    let id = String(cString: identifier)
    var error: Unmanaged<CFError>?
    guard let acl = SecAccessControlCreateWithFlags(nil, kSecAttrAccessibleWhenUnlockedThisDeviceOnly, [.privateKeyUsage, .biometryCurrentSet], &error) else {
        if let error = error { _ = error.takeRetainedValue() }; return -50
    }
    let c = context("Enable Touch ID for the Mailane vault"); defer { c.invalidate() }
    do {
        let enclave = try SecureEnclave.P256.KeyAgreement.PrivateKey(accessControl: acl, authenticationContext: c)
        let peer = P256.KeyAgreement.PrivateKey()
        // The ephemeral software private key and enclave public key produce
        // the same ECDH secret as the inverse operation during unwrap.
        // No biometric-gated private-key operation is needed here.
        let key = wrappingKey(try peer.sharedSecretFromKeyAgreement(with: enclave.publicKey), id)
        var plain = Data(bytes: raw, count: 32); defer { plain.resetBytes(in: 0..<plain.count) }
        let sealed = try AES.GCM.seal(plain, using: key, authenticating: aad(id))
        guard let combined = sealed.combined else { return -26275 }
        let record = Record(version: 1, privateKey: enclave.dataRepresentation, ephemeralPublicKey: peer.publicKey.x963Representation, wrappedKey: combined)
        let bytes = try JSONEncoder().encode(record)
        guard bytes.count <= capacity else { return -50 }
        bytes.copyBytes(to: output, count: bytes.count)
        written.pointee = bytes.count
        return 0
    } catch { return status(error) }
}
@_cdecl("mailane_enclave_unwrap") public func unwrap(_ identifier: UnsafePointer<CChar>, _ bytes: UnsafePointer<UInt8>, _ count: Int, _ output: UnsafeMutablePointer<UInt8>) -> Int32 {
    guard count > 0 && count <= 16384 else { return -50 }
    guard availability() == 0 else { return -25291 }
    let id = String(cString: identifier)
    let c = context("Unlock the Mailane credential vault"); defer { c.invalidate() }
    do {
        let record = try JSONDecoder().decode(Record.self, from: Data(bytes: bytes, count: count))
        guard record.version == 1, record.ephemeralPublicKey.count == 65, record.wrappedKey.count == 60 else { return -26275 }
        let enclave = try SecureEnclave.P256.KeyAgreement.PrivateKey(dataRepresentation: record.privateKey, authenticationContext: c)
        let peer = try P256.KeyAgreement.PublicKey(x963Representation: record.ephemeralPublicKey)
        let key = wrappingKey(try enclave.sharedSecretFromKeyAgreement(with: peer), id)
        var plain = try AES.GCM.open(AES.GCM.SealedBox(combined: record.wrappedKey), using: key, authenticating: aad(id))
        defer { plain.resetBytes(in: 0..<plain.count) }
        guard plain.count == 32 else { return -26275 }
        plain.copyBytes(to: output, count: 32)
        return 0
    } catch { return status(error) }
}
