declare module 'snarkjs' {
  export type Groth16Proof = {
    pi_a: string[]
    pi_b: string[][]
    pi_c: string[]
    protocol: string
    curve: string
  }
  export const groth16: {
    fullProve(
      input: Record<string, bigint | bigint[]>,
      wasm: Uint8Array,
      zkey: Uint8Array,
      logger?: undefined,
      calculator?: undefined,
      options?: { singleThread?: boolean },
    ): Promise<{ proof: Groth16Proof; publicSignals: string[] }>
    verify(key: unknown, publicSignals: string[], proof: Groth16Proof): Promise<boolean>
  }
}
