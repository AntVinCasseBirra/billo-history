/**
 * Get days between two dates
 * @param {*} start 
 * @param {*} end 
 * @returns 
 */
function getDaysBetween(start, end) {

    const days = [];
    const current = new Date(`${start}T00:00:00Z`);
    const last = new Date(`${end}T00:00:00Z`);

    while (current <= last) {
        days.push(current.toISOString().slice(0, 10));
        current.setUTCDate(current.getUTCDate() + 1);
    }

    return days;
}

module.exports = { getDaysBetween };