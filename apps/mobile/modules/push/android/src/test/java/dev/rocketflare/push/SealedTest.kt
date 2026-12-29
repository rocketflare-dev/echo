package dev.rocketflare.push

import java.math.BigInteger
import java.security.AlgorithmParameters
import java.security.KeyFactory
import java.security.spec.ECGenParameterSpec
import java.security.spec.ECParameterSpec
import java.security.spec.ECPrivateKeySpec
import java.util.Base64
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

/** The example of RFC 8291, appendix A, which `notifications.test.ts` has the server encrypt. */
class SealedTest {
  private fun bytes(text: String) = Base64.getUrlDecoder().decode(text)

  private val curve = AlgorithmParameters.getInstance("EC").run {
    init(ECGenParameterSpec("secp256r1"))
    getParameterSpec(ECParameterSpec::class.java)
  }
  private val own = KeyFactory.getInstance("EC").generatePrivate(
    ECPrivateKeySpec(BigInteger(1, bytes("q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94")), curve)
  )
  private val point =
    bytes("BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4")
  private val auth = bytes("BTBZMqHH6r4Tts7J_aSIgg")
  private val body = bytes(
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN"
  )

  @Test
  fun `R1 opens what the server encrypted for this phone`() {
    assertEquals("When I grow up, I want to be a watermelon", String(Sealed.open(body, own, point, auth, curve)))
  }

  @Test
  fun `R1 refuses one that was changed, cut short or made for another phone`() {
    val changed = body.clone().also { it[it.size - 1] = (it.last() + 1).toByte() }
    assertThrows(Exception::class.java) { Sealed.open(changed, own, point, auth, curve) }
    assertThrows(Exception::class.java) { Sealed.open(body.copyOf(40), own, point, auth, curve) }
    assertThrows(Exception::class.java) { Sealed.open(body, own, point, ByteArray(16), curve) }
  }
}
