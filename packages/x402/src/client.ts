/** Automatic spending is disabled while the challenge-bound transfer flow is incomplete. */
export class X402Client {
  constructor(private aerisClient: any, private sessionKey: any) {}
  async fetch(url: string, init: RequestInit = {}): Promise<Response> {
    const response = await fetch(url, init);
    if (response.status === 402) throw new Error("Automatic payment is unavailable");
    return response;
  }
}
