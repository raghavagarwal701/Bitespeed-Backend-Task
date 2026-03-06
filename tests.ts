import fs from 'fs';

async function fetchIdentify(payload: any) {
    const res = await fetch('http://localhost:3000/identify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
    });
    return res.json();
}

async function runTests() {
    console.log("=== Starting Identity Tests ===");

    // Clean DB before starting (for clean test run)
    // We're just relying on SQLite, we can just delete dev.db and re-push in bash script, 
    // but a reset is helpful here since the endpoint doesn't support deletes.

    // Scenario 1: New contact
    console.log("\n--- Scenario 1: New Contact ---");
    let res = await fetchIdentify({ email: "lorraine@hillvalley.edu", phoneNumber: "123456" });
    console.log(JSON.stringify(res, null, 2));

    // Scenario 2: New email, same phone -> should create secondary
    console.log("\n--- Scenario 2: Secondary Contact ---");
    res = await fetchIdentify({ email: "mcfly@hillvalley.edu", phoneNumber: "123456" });
    console.log(JSON.stringify(res, null, 2));

    // Scenario 3: Same request again -> shouldn't create anything, just return cluster
    console.log("\n--- Scenario 3: Existing Cluster ---");
    res = await fetchIdentify({ email: "mcfly@hillvalley.edu", phoneNumber: "123456" });
    console.log(JSON.stringify(res, null, 2));

    // Scenario 4: Linking two primary contacts into one main cluster.
    console.log("\n--- Scenario 4: Primary to Secondary Conversion ---");
    await fetchIdentify({ email: "george@hillvalley.edu", phoneNumber: "919191" });
    await fetchIdentify({ email: "biffsucks@hillvalley.edu", phoneNumber: "717171" });

    // Now link them
    res = await fetchIdentify({ email: "george@hillvalley.edu", phoneNumber: "717171" });
    console.log(JSON.stringify(res, null, 2));
}

runTests().catch(console.error);
