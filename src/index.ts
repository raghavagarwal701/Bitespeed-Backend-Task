import express, { Request, Response } from 'express';
import { PrismaClient, Contact } from '@prisma/client';

const app = express();
app.use(express.json());

const prisma = new PrismaClient();

app.post('/identify', async (req: Request, res: Response): Promise<any> => {
    const { email, phoneNumber } = req.body;

    if (!email && !phoneNumber) {
        return res.status(400).json({ error: "Either email or phoneNumber must be provided." });
    }

    // Find all contacts matching either email or phoneNumber
    const matchedContacts = await prisma.contact.findMany({
        where: {
            OR: [
                { email: email || undefined },
                { phoneNumber: String(phoneNumber) || undefined }
            ].filter(condition => Object.values(condition)[0] !== undefined)
        }
    });

    if (matchedContacts.length === 0) {
        // Scenario 1: No match, create a primary contact
        const newContact = await prisma.contact.create({
            data: {
                email: email || null,
                phoneNumber: phoneNumber ? String(phoneNumber) : null,
                linkPrecedence: "primary",
            }
        });

        return res.status(200).json({
            contact: {
                primaryContatctId: newContact.id,
                emails: newContact.email ? [newContact.email] : [],
                phoneNumbers: newContact.phoneNumber ? [newContact.phoneNumber] : [],
                secondaryContactIds: []
            }
        });
    }

    // Find roots of all matched contacts.
    let rootIds = new Set<number>();
    for (const contact of matchedContacts) {
        let currentContact: Contact | null = contact;
        while (currentContact && currentContact.linkedId) {
            currentContact = await prisma.contact.findUnique({ where: { id: currentContact.linkedId } });
        }
        if (currentContact) rootIds.add(currentContact.id);
    }

    // Fetch all roots to find the absolute oldest.
    const roots = await prisma.contact.findMany({
        where: { id: { in: Array.from(rootIds) } },
        orderBy: { createdAt: 'asc' }
    });

    const absolutePrimary = roots[0];

    // If there are multiple roots, the newer ones become secondary to the absolute oldest.
    if (roots.length > 1) {
        const secondaryRoots = roots.slice(1);
        for (const secRoot of secondaryRoots) {
            // 1. Mark the root itself as secondary
            await prisma.contact.update({
                where: { id: secRoot.id },
                data: { linkedId: absolutePrimary.id, linkPrecedence: 'secondary' }
            });
            // 2. Change all nodes that pointed to the old root to point to the new absolute root
            await prisma.contact.updateMany({
                where: { linkedId: secRoot.id },
                data: { linkedId: absolutePrimary.id }
            });
        }
    }

    // After linking all past roots to the absolute primary, get the whole cluster.
    const fullCluster = await prisma.contact.findMany({
        where: {
            OR: [
                { id: absolutePrimary.id },
                { linkedId: absolutePrimary.id }
            ]
        },
        orderBy: { createdAt: 'asc' }
    });

    // Check if we need to insert a NEW secondary contact because the input has novel info.
    let clusterEmails = fullCluster.map(c => c.email).filter(Boolean) as string[];
    let clusterPhones = fullCluster.map(c => c.phoneNumber).filter(Boolean) as string[];

    const incomingEmail = email ? String(email) : null;
    const incomingPhone = phoneNumber ? String(phoneNumber) : null;

    const hasNewEmail = incomingEmail && !clusterEmails.includes(incomingEmail);
    const hasNewPhone = incomingPhone && !clusterPhones.includes(incomingPhone);

    if (hasNewEmail || hasNewPhone) {
        // If we provided BOTH email and phone in the request but ONLY ONE is actually new to the cluster,
        // it still means this is new info and creating a new node is necessary to preserve the novel pair.
        const newSecondary = await prisma.contact.create({
            data: {
                email: incomingEmail,
                phoneNumber: incomingPhone,
                linkedId: absolutePrimary.id,
                linkPrecedence: 'secondary'
            }
        });
        fullCluster.push(newSecondary);
    }

    // Final aggregation
    const finalEmails = new Set<string>();
    const finalPhones = new Set<string>();
    const secondaryContactIds: number[] = [];

    for (const c of fullCluster) {
        if (c.email) finalEmails.add(c.email);
        if (c.phoneNumber) finalPhones.add(c.phoneNumber);
        if (c.id !== absolutePrimary.id) secondaryContactIds.push(c.id);
    }

    // Formatting response, ensuring primary info is first
    const outEmails = Array.from(finalEmails);
    if (absolutePrimary.email) {
        const idx = outEmails.indexOf(absolutePrimary.email);
        if (idx > -1) {
            outEmails.splice(idx, 1);
            outEmails.unshift(absolutePrimary.email);
        }
    }

    const outPhones = Array.from(finalPhones);
    if (absolutePrimary.phoneNumber) {
        const idx = outPhones.indexOf(absolutePrimary.phoneNumber);
        if (idx > -1) {
            outPhones.splice(idx, 1);
            outPhones.unshift(absolutePrimary.phoneNumber);
        }
    }

    return res.status(200).json({
        contact: {
            primaryContatctId: absolutePrimary.id,
            emails: outEmails,
            phoneNumbers: outPhones,
            secondaryContactIds: secondaryContactIds
        }
    });

});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`Bitespeed identity service running on port ${PORT}`);
});
