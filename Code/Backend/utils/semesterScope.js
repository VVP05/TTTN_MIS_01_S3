const mongoose = require('mongoose');
const Semester = require('../models/Semester');

async function resolveSemesterScope(requestedSemesterId) {
    const semesters = await Semester.find().sort({ is_active: -1, createdAt: -1 }).lean();
    const activeSemester = semesters.find(sem => sem.is_active) || semesters[0] || null;
    const raw = String(requestedSemesterId || '').trim();

    if (raw === 'all' || semesters.length === 0) {
        return {
            semesters,
            activeSemester,
            selectedSemesterId: 'all',
            topicSemesterQuery: {},
            milestoneSemesterQuery: {},
            matchesTopicSemester: () => true
        };
    }

    if (raw === 'legacy') {
        return {
            semesters,
            activeSemester,
            selectedSemesterId: 'legacy',
            topicSemesterQuery: { $or: [{ semester_id: null }, { semester_id: { $exists: false } }] },
            milestoneSemesterQuery: { $or: [{ semesterId: null }, { semesterId: { $exists: false } }] },
            matchesTopicSemester: topic => !topic?.semester_id
        };
    }

    const matched = raw && mongoose.Types.ObjectId.isValid(raw)
        ? semesters.find(sem => String(sem._id) === raw)
        : null;
    const target = matched || activeSemester;

    if (!target) {
        return {
            semesters,
            activeSemester,
            selectedSemesterId: 'all',
            topicSemesterQuery: {},
            milestoneSemesterQuery: {},
            matchesTopicSemester: () => true
        };
    }

    const targetId = new mongoose.Types.ObjectId(target._id);
    const targetIdStr = String(target._id);

    return {
        semesters,
        activeSemester,
        selectedSemesterId: targetIdStr,
        topicSemesterQuery: { semester_id: targetId },
        milestoneSemesterQuery: { semesterId: targetId },
        matchesTopicSemester: topic => String(topic?.semester_id || '') === targetIdStr
    };
}

module.exports = { resolveSemesterScope };
