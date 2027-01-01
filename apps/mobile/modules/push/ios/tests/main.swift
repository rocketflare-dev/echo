// The example of RFC 8291, appendix A, which `notifications.test.ts` has the server encrypt, as in `SealedTest.kt`.
// On a Mac, from this folder: swiftc -o /tmp/push-test main.swift ../shared/Sealed.swift ../shared/Place.swift && /tmp/push-test
import CryptoKit
import Foundation

func bytes(_ text: String) -> Data { Data(base64Url: text)! }
func check(_ held: Bool, _ what: String) {
  print(held ? "ok   \(what)" : "FAIL \(what)")
  if !held { exit(1) }
}

let own = try P256.KeyAgreement.PrivateKey(rawRepresentation: bytes("q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94"))
let auth = bytes("BTBZMqHH6r4Tts7J_aSIgg")
let body = bytes(
  "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN"
)
let opened = try Sealed.open(body, own: own, auth: auth)
check(String(decoding: opened, as: UTF8.self) == "When I grow up, I want to be a watermelon", "opens what was encrypted for this phone")
var changed = body
changed[changed.count - 1] ^= 1
check((try? Sealed.open(changed, own: own, auth: auth)) == nil, "refuses one that was changed")
check((try? Sealed.open(body.prefix(40), own: own, auth: auth)) == nil, "refuses one cut short")
check((try? Sealed.open(body, own: own, auth: Data(count: 16))) == nil, "refuses one made for other keys")
check((try? Sealed.open(body, own: P256.KeyAgreement.PrivateKey(), auth: auth)) == nil, "refuses one made for another phone")

let id = "0F8fad5b-d9cb-469f-a165-70867728950e"
let said = Place(title: "Sam in #x in #general", url: "/open/1?to=%2Fchannels%2F\(id)%3Fmessage%3D9")
check(said.sender == "Sam in #x" && said.channel == "#general" && said.conversation == id.lowercased(), "says who and where")
let direct = Place(title: "Sam", url: "/channels/\(id)?message=9")
check(direct.sender == "Sam" && direct.channel == nil && direct.conversation == id.lowercased(), "a direct message has no channel")
