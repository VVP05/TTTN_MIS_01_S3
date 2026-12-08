const mongoose = require('mongoose');
const Milestone = require('../models/Milestone');
const Topic = require('../models/Topic');
const Submission = require('../models/Submission');
const Semester = require('../models/Semester');
const User = require('../models/User');
const { notifyUsers } = require('../services/notificationService');

let indexSynced = false;
async function ensureSemesterMilestoneIndex() {
    if (indexSynced) return;
    try {
        await Milestone.collection.dropIndex('lecturerCode_1_topicId_1_step_1');
    } catch (error) {
        // Chỉ bỏ qua nếu index cũ không tồn tại
    }
    try {
        await Milestone.syncIndexes();
    } catch (error) {
        console.error('Lỗi đồng bộ index Milestone:', error.message);
    }
    indexSynced = true;
}

const resolveTargetSemesterId = async (rawSemesterId) => {
    const value = String(rawSemesterId || '').trim();
    if (value === 'legacy' || value === 'none' || value === 'null') {
        return null;
    }
    if (value && mongoose.Types.ObjectId.isValid(value)) {
        return new mongoose.Types.ObjectId(value);
    }
    const activeSemester = await Semester.findOne({ is_active: true }).select('_id').lean();
    return activeSemester?._id || null;
};

const getStatus = (milestone) => {
    const now = new Date();
    if (now < milestone.startDate) return 'upcoming';
    if (now <= milestone.endDate) return 'active';
    return 'closed';
};

const serializeMilestone = (milestone) => ({
    _id: milestone._id,
    semesterId: milestone.semesterId || null,
    step: milestone.step,
    name: milestone.name,
    desc: milestone.desc,
    startDate: milestone.startDate,
    endDate: milestone.endDate,
    allowLate: milestone.allowLate,
    status: getStatus(milestone)
});

const validateMilestone = (body) => {
    const name = String(body.name || '').trim();
    const startDate = new Date(body.startDate);
    const endDate = new Date(body.endDate);

    if (!name || !body.startDate || !body.endDate || Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
        return { error: 'Vui lòng nhập tên, thời gian bắt đầu và hạn nộp hợp lệ.' };
    }
    if (endDate <= startDate) {
        return { error: 'Hạn nộp phải sau thời gian bắt đầu.' };
    }

    return {
        value: {
            name,
            desc: String(body.desc || '').trim(),
            startDate,
            endDate,
            allowLate: body.allowLate === true
        }
    };
};

exports.getLecturerMilestones = async (req, res) => {
    try {
        const [targetSemesterId, semesters, hasLegacyMilestones] = await Promise.all([
            resolveTargetSemesterId(req.query.semesterId),
            Semester.find().sort({ is_active: -1, start_date: -1, createdAt: -1 }).select('_id name is_active start_date').lean(),
            Milestone.exists({ lecturerCode: req.user.user_code, topicId: null, semesterId: null })
        ]);

        const milestones = await Milestone.find({
            lecturerCode: req.user.user_code,
            topicId: null,
            semesterId: targetSemesterId
        })
            .sort({ step: 1 })
            .lean();

        return res.json({
            success: true,
            data: milestones.map(serializeMilestone),
            semesterId: targetSemesterId,
            semesters,
            hasLegacyMilestones: Boolean(hasLegacyMilestones)
        });
    } catch (error) {
        console.error('Lỗi lấy milestone giảng viên:', error);
        return res.status(500).json({ success: false, message: 'Không thể tải danh sách milestone.' });
    }
};

exports.getStudentMilestones = async (req, res) => {
    try {
        const userCode = String(req.user.user_code || '').trim();
        const codePattern = new RegExp(`^${userCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
        const topic = await Topic.findOne({
            status: 'APPROVED',
            $or: [
                { leader_code: codePattern },
                { member2_code: codePattern },
                { member3_code: codePattern }
            ]
        }).select('lecturer_code semester_id').lean();

        if (!topic?.lecturer_code) {
            return res.json({ success: true, data: [] });
        }

        let milestones = [];
        if (topic.semester_id) {
            milestones = await Milestone.find({
                lecturerCode: topic.lecturer_code,
                topicId: null,
                semesterId: topic.semester_id
            }).sort({ step: 1 }).lean();
        }
        if (!milestones.length) {
            milestones = await Milestone.find({
                lecturerCode: topic.lecturer_code,
                topicId: null,
                semesterId: null
            }).sort({ step: 1 }).lean();
        }

        return res.json({ success: true, data: milestones.map(serializeMilestone) });
    } catch (error) {
        console.error('Lỗi lấy milestone sinh viên:', error);
        return res.status(500).json({ success: false, message: 'Không thể tải hạn nộp bài.' });
    }
};

exports.createMilestone = async (req, res) => {
    try {
        await ensureSemesterMilestoneIndex();
        const validation = validateMilestone(req.body);
        if (validation.error) return res.status(400).json({ success: false, message: validation.error });

        const targetSemesterId = await resolveTargetSemesterId(req.body.semesterId);
        const topicQuery = {
            lecturer_code: req.user.user_code,
            status: 'APPROVED',
            ...(targetSemesterId
                ? { $or: [{ semester_id: targetSemesterId }, { semester_id: null }] }
                : { semester_id: null })
        };

        const [topics, existingSteps] = await Promise.all([
            Topic.find(topicQuery).select('leader_code member2_code member3_code').lean(),
            Milestone.find({
                lecturerCode: req.user.user_code,
                topicId: null,
                semesterId: targetSemesterId
            }).select('step').lean()
        ]);

        const usedSteps = new Set(existingSteps.map(item => item.step));
        let step = 1;
        while (usedSteps.has(step)) step++;

        const milestone = await Milestone.create({
            ...validation.value,
            lecturerCode: req.user.user_code,
            semesterId: targetSemesterId,
            topicId: null,
            step
        });

        const startDate = milestone.startDate.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
        const endDate = milestone.endDate.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
        const lecturerCode = String(req.user?.user_code || '').trim().toUpperCase();
        const lecturerUser = req.user?.full_name
            ? null
            : await User.findOne({ user_code: lecturerCode }).select('full_name').lean();
        const lecturerName = String(req.user?.full_name || lecturerUser?.full_name || '').trim() || 'Giảng viên hướng dẫn';
        await notifyUsers(
            topics.flatMap(topic => [topic.leader_code, topic.member2_code, topic.member3_code]),
            {
                title: `Milestone mới: ${milestone.name}`,
                content: `${lecturerName} đã tạo milestone "${milestone.name}". ${milestone.desc ? `${milestone.desc} ` : ''}Thời gian bắt đầu: ${startDate}. Hạn nộp: ${endDate}.`,
                eventKey: `milestone-created:${milestone._id}`,
                type: 'LECTURER',
                senderName: lecturerName
            }
        );

        return res.status(201).json({ success: true, data: serializeMilestone(milestone) });
    } catch (error) {
        console.error('Lỗi tạo milestone:', error);
        return res.status(500).json({ success: false, message: 'Không thể tạo milestone.' });
    }
};

exports.updateMilestone = async (req, res) => {
    try {
        const validation = validateMilestone(req.body);
        if (validation.error) return res.status(400).json({ success: false, message: validation.error });

        const milestone = await Milestone.findOneAndUpdate(
            { _id: req.params.milestoneId, lecturerCode: req.user.user_code, topicId: null },
            validation.value,
            { new: true, runValidators: true }
        );
        if (!milestone) return res.status(404).json({ success: false, message: 'Không tìm thấy milestone.' });
        return res.json({ success: true, data: serializeMilestone(milestone) });
    } catch (error) {
        console.error('Lỗi cập nhật milestone:', error);
        return res.status(500).json({ success: false, message: 'Không thể cập nhật milestone.' });
    }
};

exports.deleteMilestone = async (req, res) => {
    try {
        const milestone = await Milestone.findOne({ _id: req.params.milestoneId, lecturerCode: req.user.user_code, topicId: null });
        if (!milestone) return res.status(404).json({ success: false, message: 'Không tìm thấy milestone.' });

        const topicQuery = {
            lecturer_code: req.user.user_code,
            status: 'APPROVED',
            ...(milestone.semesterId
                ? { semester_id: milestone.semesterId }
                : { semester_id: null })
        };

        const topics = await Topic.find(topicQuery)
            .select(`_id milestone${milestone.step}_file`)
            .lean();
        const hasTopicSubmission = topics.some(topic => {
            const file = topic[`milestone${milestone.step}_file`];
            return file && (file.name || file.path || file.filename);
        });
        const hasSubmission = topics.length > 0 && await Submission.exists({
            topic_id: { $in: topics.map(topic => topic._id) },
            milestone: milestone.step
        });

        if (hasTopicSubmission || hasSubmission) {
            return res.status(409).json({ success: false, message: 'Không thể xóa milestone đã có sinh viên nộp bài.' });
        }

        await milestone.deleteOne();
        return res.json({ success: true, message: 'Đã xóa milestone.' });
    } catch (error) {
        console.error('Lỗi xóa milestone:', error);
        return res.status(500).json({ success: false, message: 'Không thể xóa milestone.' });
    }
};
