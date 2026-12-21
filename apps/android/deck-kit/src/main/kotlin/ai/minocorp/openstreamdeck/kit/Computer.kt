package ai.minocorp.openstreamdeck.kit

/** A paired desktop computer and the network details needed to reconnect to it. */
class Computer(
    val id: String,
    val name: String,
    val hosts: List<String>,
    val port: Int,
    fingerprint: ByteArray,
) {
    val fingerprint: ByteArray = fingerprint.copyOf()

    constructor(link: PairingLink, name: String = "") : this(
        id = link.desktopId,
        name = name,
        hosts = link.hosts,
        port = link.port,
        fingerprint = link.fingerprint,
    )

    val fingerprintHex: String
        get() = PairingLink.encodeHex(fingerprint)

    fun copy(
        id: String = this.id,
        name: String = this.name,
        hosts: List<String> = this.hosts,
        port: Int = this.port,
        fingerprint: ByteArray = this.fingerprint,
    ): Computer = Computer(
        id = id,
        name = name,
        hosts = hosts,
        port = port,
        fingerprint = fingerprint,
    )

    override fun equals(other: Any?): Boolean {
        if (this === other) return true
        if (other !is Computer) return false
        return id == other.id &&
            name == other.name &&
            hosts == other.hosts &&
            port == other.port &&
            fingerprint.contentEquals(other.fingerprint)
    }

    override fun hashCode(): Int {
        var result = id.hashCode()
        result = 31 * result + name.hashCode()
        result = 31 * result + hosts.hashCode()
        result = 31 * result + port
        result = 31 * result + fingerprint.contentHashCode()
        return result
    }

    override fun toString(): String =
        "Computer(id=$id, name=$name, hosts=$hosts, port=$port)"

    companion object {
        fun fromHexFingerprint(
            id: String,
            name: String,
            hosts: List<String>,
            port: Int,
            fingerprintHex: String,
        ): Computer = Computer(
            id = id,
            name = name,
            hosts = hosts,
            port = port,
            fingerprint = PairingLink.decodeHex(fingerprintHex),
        )
    }
}
