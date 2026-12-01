const { DataTypes, Model } = require('sequelize');
const sequelize = require('./database');

/**
 * All the possible statuses of a membership:
 *  - INVITED: an admin invited the user, who did not answer yet
 *  - REQUESTED: the user asked to join, no admin answered yet
 *  - MEMBER: the user is a member of the tribe
 *  - REJECTED: the invitation (or the join request) was declined
 *  - ADMIN: the user is a member of the tribe with admin rights (the owner, or a promoted member)
 */
const MEMBERSHIP_STATUSES = ['INVITED', 'REQUESTED', 'MEMBER', 'REJECTED', 'ADMIN'];

/**
 * Statuses of the users that really belong to a tribe (they accepted the
 * invitation or own the tribe). Invited, requested and declined users are
 * NOT members: they must never see (nor be seen in) the tribe contents.
 */
const CONFIRMED_MEMBERSHIP_STATUSES = ['MEMBER', 'ADMIN'];

class GroupMembership extends Model { }

GroupMembership.init({
    id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true
    },
    status: {
        type: DataTypes.ENUM(...MEMBERSHIP_STATUSES),
        allowNull: false
    },
    requestedAt: DataTypes.DATE,
    lastStatusChange: DataTypes.DATE
}, { sequelize, modelName: 'groupMembership' });

module.exports = GroupMembership;
module.exports.MEMBERSHIP_STATUSES = MEMBERSHIP_STATUSES;
module.exports.CONFIRMED_MEMBERSHIP_STATUSES = CONFIRMED_MEMBERSHIP_STATUSES;
