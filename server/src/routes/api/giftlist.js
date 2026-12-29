const express = require('express');
const { Op } = require('sequelize');

const { authenticateJWT } = require('./auth');

const { GiftList, Gift, User, GroupAccess, CONFIRMED_MEMBERSHIP_STATUSES } = require('../../model');
const logger = require('../../logger');
const giftlistcontroller = require('../../controller/giftlistcontroller');

const giftListApi = express.Router();

/**
 * Get the lists of the current logged in user.
 */
giftListApi.get('/', authenticateJWT, async (req, res) => {
    const allMyLists = await GiftList.findAll({
        where: {
            ownerId: req.user.id
        },
        include: ['owner', { model: GroupAccess, attributes: ['groupId'] }]
    });

    res.json(allMyLists);
});



/**
 * Get user's own lists and lists from tribes they are members of.
 * Each list includes its groupAccesses so the client can determine collaborative editability.
 */
giftListApi.get('/all', authenticateJWT, async (req, res) => {
    const { Group, GroupMembership } = require('../../model');

    // Get user's tribes (where they are admin or member, not invited / requested / declined)
    const userTribes = await Group.findAll({
        include: [{
            model: GroupMembership,
            where: {
                userId: req.user.id,
                status: {
                    [Op.in]: CONFIRMED_MEMBERSHIP_STATUSES
                }
            }
        }],
        attributes: ['id', 'name']
    });

    // For each tribe, get all confirmed members and their lists
    const tribeListsMap = {};
    for (const tribe of userTribes) {
        const confirmedMemberships = await GroupMembership.findAll({
            where: {
                groupId: tribe.id,
                status: {
                    [Op.in]: CONFIRMED_MEMBERSHIP_STATUSES
                }
            },
            attributes: ['userId']
        });

        const memberIds = confirmedMemberships.map(m => m.userId);

        // Get all lists owned by these members (include groupAccesses)
        const tribeLists = await GiftList.findAll({
            where: {
                ownerId: {
                    [Op.in]: memberIds
                }
            },
            include: [
                'owner',
                { model: GroupAccess, attributes: ['groupId'] }
            ]
        });

        tribeListsMap[tribe.id] = tribeLists;
    }

    // Get user's own lists (include groupAccesses)
    const myLists = await GiftList.findAll({
        where: {
            ownerId: req.user.id
        },
        include: [
            'owner',
            { model: GroupAccess, attributes: ['groupId'] }
        ]
    });

    res.json({
        myLists: myLists,
        userTribes: userTribes,
        tribeListsMap: tribeListsMap
    });
});

/**
 * Get the group accesses for a specific list (owner only).
 */
giftListApi.get('/:id/access', authenticateJWT, async (req, res) => {
    const listId = req.params.id;
    try {
        const list = await GiftList.findOne({
            where: { id: listId, ownerId: req.user.id },
            include: [{ model: GroupAccess, attributes: ['groupId'] }]
        });

        if (!list) {
            res.status(404).send('List not found or you are not the owner.').end();
            return;
        }

        res.status(200).json(list.groupAccesses.map(ga => ga.groupId));
    } catch (error) {
        logger.error(`Cannot get group accesses for list ${listId}: ${error}`);
        res.status(500).send(error).end();
    }
});

/**
 * Get the list contents whose ID is given as path parameter :id
 */
giftListApi.get('/contents/:id', authenticateJWT, async (req, res) => {
    const listId = req.params.id;
    if (!listId) {
        res.status(403).send('Invalid gift list id').end();
        return;
    }

    try {
        const listContents = await giftlistcontroller.viewGiftListContents(listId, req.user.id);
        logger.debug(`Found gifts: ${JSON.stringify(listContents, null, 2)}`);
        res.status(200).json(listContents);
    } catch (error) {
        res.status(500).send(error).end()
    };
});

/**
 * Persist the complete display order of a list. Requiring every gift exactly
 * once prevents a filtered or stale client from dropping gifts from the order.
 */
giftListApi.put('/:id/gifts/ranks', authenticateJWT, async (req, res) => {
    const listId = req.params.id;
    const { giftIds } = req.body;

    if (!listId || !Array.isArray(giftIds)) {
        res.status(400).send('A complete giftIds array is required.').end();
        return;
    }

    try {
        const authorized = await giftlistcontroller.isUserAuthorizedToEdit(listId, req.user.id);
        if (!authorized) {
            res.status(403).send('You do not have permission to reorder gifts in this list.').end();
            return;
        }

        const ranks = await giftlistcontroller.reorderGiftRanks(listId, giftIds);
        if (ranks === null) {
            res.status(409).send('The gift order is stale or incomplete. Reload the list and try again.').end();
            return;
        }

        await giftlistcontroller.touchList(listId);
        res.status(200).json({ ranks });
    } catch (error) {
        logger.error(`Cannot reorder gifts in list ${listId}: ${error}`);
        res.status(500).send('Cannot reorder gifts.').end();
    }
});

/**
 * Create or update a list for the current logged-in user.
 * Accepts isCollaborative (boolean) and groupIds (string[]) in the body.
 * Returns the saved list.
 */
giftListApi.post('/', authenticateJWT, async (req, res) => {
    try {
        const newGiftList = await giftlistcontroller.addOrUpdateGiftList(req.body, req.user.id);

        if (!newGiftList) {
            res.status(403).send('Cannot create or update list.').end();
            return;
        }

        // Handle group accesses if the list is collaborative
        const { groupIds } = req.body;
        if (groupIds !== undefined) {
            await giftlistcontroller.setGroupAccesses(newGiftList.id, groupIds, req.user.id);
        } else if (newGiftList.isCollaborative === false) {
            // If collaborative was explicitly turned off, clear all group accesses
            await giftlistcontroller.setGroupAccesses(newGiftList.id, [], req.user.id);
        }

        res.status(200).json(newGiftList);
    } catch (error) {
        res.status(500).send(error).end();
    }
});

/**
 * Delete the gifts taken for more than 6 months from the list :id.
 * Owner only. Returns the number of deleted gifts.
 * Declared before DELETE /:id so that it is matched first.
 */
giftListApi.delete('/:id/old-taken-gifts', authenticateJWT, async (req, res) => {
    const listId = req.params.id;
    if (!listId) {
        res.status(403).send('Invalid gift list id').end();
        return;
    }

    try {
        const deleted = await giftlistcontroller.deleteOldTakenGifts(listId, req.user.id, 6);

        if (deleted === null) {
            res.status(403).send('List not found or you are not the owner of this list.').end();
            return;
        }

        res.status(200).json({ deleted });
    } catch (error) {
        logger.error(error);
        res.status(500).send('Cannot delete old taken gifts.').end();
    }
});

giftListApi.delete('/:id', authenticateJWT, async (req, res) => {
    const listId = req.params.id;
    if (!listId) {
        res.status(403).send('Invalid gift list id').end();
        return;
    }

    try {
        const theList = await GiftList.findOne({
            where: {
                id: listId,
                ownerId: req.user.id
            },
            include: [Gift]
        });

        if (theList === null) {
            res.status(403).send('List not found').end();
            return;
        }

        // supprimer aussi toutes les clefs etrangeres de la liste

        theList.destroy()
            .then(() => {
                res.status(200).send('Success');
            });

    } catch (error) {
        console.log('Cannot delete gift list: ', error);
        res.status(500).send(error).end();
    }
});

module.exports = { giftListApi };
