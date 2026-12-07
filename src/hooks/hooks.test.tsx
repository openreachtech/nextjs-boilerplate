import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { useCan } from "@/hooks/useCan";
import { SessionContext, useSession } from "@/hooks/useSession";
import { sessionOf, type Session } from "@/lib/session";

function buildSession(canWrite: boolean): Session {
  const data = sessionOf({
    user: { id: 1, username: "alice", email: "alice@example.com" },
    customers: [{ id: 10, name: "Acme", can_write: canWrite }],
  });
  return {
    ...data,
    selectCustomer: () => {},
    signOut: async () => {},
  };
}

function Probe() {
  const session = useSession();
  const canList = useCan("list_items");
  const canCreate = useCan("create_item");
  return (
    <div>
      {session.userName}:{session.selectedCustomer?.name ?? "none"}:{String(session.canWrite)}:{String(canList)}:{String(canCreate)}
    </div>
  );
}

describe("useSession and useCan", () => {
  it("throws when useSession is called outside SessionContext", () => {
    expect(() => renderToStaticMarkup(<Probe />)).toThrow("useSession is used only inside the Shell");
  });

  it("exposes picked customer write access through useSession and useCan", () => {
    const html = renderToStaticMarkup(
      <SessionContext value={buildSession(true)}>
        <Probe />
      </SessionContext>,
    );
    expect(html).toBe("<div>alice:Acme:true:true:true</div>");
  });

  it("allows list_items and denies write operations when the picked customer is read only", () => {
    const html = renderToStaticMarkup(
      <SessionContext value={buildSession(false)}>
        <Probe />
      </SessionContext>,
    );
    expect(html).toBe("<div>alice:Acme:false:true:false</div>");
  });
});
