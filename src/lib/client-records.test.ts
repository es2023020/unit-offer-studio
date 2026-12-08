// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  clientChoices,
  clientChoicesAcrossProjects,
  clientsFromOffers,
  matchedClientChoice,
  withClientRecord,
  type ClientRecord,
} from "@/lib/client-records";

// The shape the app stores: a project's proposal_dossier is jsonb, and an offer row
// keeps the client's name, email and phone as columns.
const dossier = JSON.parse(
  JSON.stringify({
    client_records: [
      { id: "", name: "Claire Bennett", email: "claire@example.com", phone: "+201000000001", notes: "wants a corner unit" },
    ],
  }),
);
const offers = JSON.parse(
  JSON.stringify([
    { client_name: "Claire Bennett", client_email: "claire@example.com", client_phone: "+201000000001" },
    { client_name: "Omar Adel", client_email: "", client_phone: "01000000002" },
    { client_name: "Omar Adel", client_email: "", client_phone: "01000000002" },
  ]),
);

describe("client records for a project", () => {
  it("offers the saved clients and the people past offers were made for, once each", () => {
    const choices = clientChoices(dossier, offers);
    expect(choices.map((record) => record.name)).toEqual(["Claire Bennett", "Omar Adel"]);
    expect(choices[0]!.notes).toBe("wants a corner unit");
  });

  it("reads a phone-only client from a past offer", () => {
    expect(clientsFromOffers(offers).map((record) => record.phone)).toContain("01000000002");
  });

  it("keeps a new client in the dossier without touching anyone else", () => {
    const next = withClientRecord(dossier, { name: "Nour Hassan", email: "nour@example.com", phone: "" });
    expect(next.client_records.map((record) => record.name)).toEqual(["Claire Bennett", "Nour Hassan"]);
    // The saved record survives untouched.
    expect(next.client_records[0]).toEqual({
      id: "email:claire@example.com",
      name: "Claire Bennett",
      email: "claire@example.com",
      phone: "+201000000001",
      notes: "wants a corner unit",
    });
  });

  it("updates the same person instead of adding a second row", () => {
    const once = withClientRecord(dossier, { name: "Nour Hassan", email: "nour@example.com" });
    const twice = withClientRecord(once, { name: "Nour Hassan", email: "nour@example.com", phone: "01000000003" });
    expect(twice.client_records.filter((record) => record.name === "Nour Hassan")).toHaveLength(1);
    expect(twice.client_records[1]!.phone).toBe("01000000003");
  });

  it("adds nobody when the client is left blank", () => {
    expect(withClientRecord(dossier, { name: " ", email: "", phone: "" }).client_records).toHaveLength(1);
  });

  it("offers a client again on the next offer, from the offer just saved", () => {
    const afterFirstOffer = JSON.parse(
      JSON.stringify({
        ...dossier,
        ...withClientRecord(dossier, {
          name: "Nour Hassan",
          email: "nour@example.com",
          phone: "01000000003",
        }),
      }),
    );
    const offersAfter = [
      ...offers,
      { client_name: "Nour Hassan", client_email: "nour@example.com", client_phone: "01000000003" },
    ];
    const choices = clientChoices(afterFirstOffer, offersAfter);
    expect(choices.map((record) => record.name)).toContain("Nour Hassan");
    expect(choices.filter((record) => record.name === "Nour Hassan")).toHaveLength(1);
  });

  it("is the offer form's picker and its save, not a helper nothing calls", () => {
    const source = readFileSync(
      path.join(process.cwd(), "src/routes/_authenticated/app/offers.tsx"),
      "utf8",
    );
    expect(source).toContain("const savedClients = clientChoicesAcrossProjects(");
    expect(source).toContain('aria-label="Saved client"');
    expect(source).toContain("withClientRecord(project.proposal_dossier");
    expect(source).toContain("saveProjectPatch(project.id");
  });
});

describe("the picker's own label", () => {
  const choices: ClientRecord[] = [
    { id: "email:a@x.com", name: "Ahmed Samy", email: "a@x.com", phone: "01000000001", notes: "" },
    { id: "phone:01000000002", name: "Nour Hassan", email: "", phone: "01000000002", notes: "" },
  ];

  it("names the client whose details are in the fields", () => {
    expect(matchedClientChoice(choices, { name: "Ahmed Samy", email: "a@x.com", phone: "01000000001" })?.name).toBe("Ahmed Samy");
    expect(matchedClientChoice(choices, { name: "  Nour Hassan ", email: "", phone: "01000000002" })?.name).toBe("Nour Hassan");
  });

  it("goes back to the placeholder once the fields are someone new", () => {
    expect(matchedClientChoice(choices, { name: "Ahmed Sami", email: "a@x.com", phone: "01000000001" })).toBeUndefined();
    expect(matchedClientChoice(choices, { name: "Ahmed Samy", email: "other@x.com", phone: "01000000001" })).toBeUndefined();
    expect(matchedClientChoice(choices, { name: "Nour Hassan", email: "n@x.com", phone: "01000000002" })).toBeUndefined();
  });

  it("goes back to the placeholder when the fields are cleared", () => {
    expect(matchedClientChoice(choices, { name: "", email: "", phone: "" })).toBeUndefined();
    expect(matchedClientChoice([], { name: "Ahmed Samy", email: "a@x.com", phone: "01000000001" })).toBeUndefined();
  });
});

describe("the picker reads every project, once per person", () => {
  const projects = [
    {
      id: "p1",
      proposal_dossier: {
        client_records: [
          { id: "email:a@x.com", name: "Ahmed Samy", email: "a@x.com", phone: "01000000001", notes: "" },
        ],
      },
    },
    {
      id: "p2",
      proposal_dossier: {
        client_records: [
          { id: "email:a@x.com", name: "Ahmed Samy", email: "a@x.com", phone: "", notes: "Wants a corner unit" },
        ],
      },
    },
  ];

  it("lists one entry for a buyer known to two projects, with the blanks filled in", () => {
    const choices = clientChoicesAcrossProjects(projects, []);
    const ahmed = choices.filter((record) => record.name === "Ahmed Samy");
    expect(ahmed).toHaveLength(1);
    expect(ahmed[0]!.phone).toBe("01000000001");
    expect(ahmed[0]!.notes).toBe("Wants a corner unit");
  });

  it("merges the same person typed separately in two projects", () => {
    const choices = clientChoicesAcrossProjects(
      [
        { id: "p1", proposal_dossier: {} },
        { id: "p2", proposal_dossier: {} },
      ],
      [
        { project_id: "p1", client_name: "Nour Hassan", client_email: "", client_phone: "" },
        { project_id: "p2", client_name: " nour  hassan ", client_email: "nour@example.com", client_phone: "" },
      ],
    );
    const nour = choices.filter((record) => record.name.trim().toLowerCase().startsWith("nour"));
    expect(nour).toHaveLength(1);
    expect(nour[0]!.email).toBe("nour@example.com");
  });

  it("keeps two different people apart, sorted by name", () => {
    const choices = clientChoicesAcrossProjects(projects, [
      { project_id: "p1", client_name: "Zeinab Adel", client_email: "z@example.com", client_phone: "" },
    ]);
    expect(choices.map((record) => record.name)).toEqual(["Ahmed Samy", "Zeinab Adel"]);
  });
});
