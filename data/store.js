function createCollection(initialRecords = []) {
  const records = [...initialRecords];
  let nextId = records.length + 1;

  return {
    list() {
      return [...records];
    },
    get(id) {
      return records.find(record => record.id === id);
    },
    create(values) {
      const record = { id: nextId++, ...values };
      records.push(record);
      return record;
    },
    replace(id, values) {
      const index = records.findIndex(record => record.id === id);
      const record = { id, ...values };
      records[index] = record;
      return record;
    },
    remove(id) {
      const index = records.findIndex(record => record.id === id);
      records.splice(index, 1);
    }
  };
}

const rooms = createCollection([
  {
    id: 1,
    name: 'Переговорная «Альфа»',
    roomNumber: '101',
    location: 'Главный корпус',
    floor: 1,
    capacity: 12,
    description: 'Просторная комната для встреч команды и презентаций.'
  },
  {
    id: 2,
    name: 'Переговорная «Бета»',
    roomNumber: '204',
    location: 'Главный корпус',
    floor: 2,
    capacity: 6,
    description: 'Небольшая переговорная для рабочих обсуждений.'
  },
  {
    id: 3,
    name: 'Комната «Гамма»',
    roomNumber: '305',
    location: 'Учебный корпус',
    floor: 3,
    capacity: 20,
    description: 'Комната для семинаров, совместной работы и больших встреч.'
  }
]);

const users = createCollection([
  { id: 1, name: 'Анна Волкова', email: 'anna@example.com' }
]);

const bookings = createCollection([
  {
    id: 1,
    roomId: 1,
    userId: 1,
    startsAt: '2030-01-15T09:00:00.000Z',
    endsAt: '2030-01-15T10:00:00.000Z',
    status: 'active'
  }
]);

function roomNumberInUse(roomNumber, exceptId) {
  return rooms.list().some(room => room.roomNumber === roomNumber && room.id !== exceptId);
}

function hasRoomBookings(roomId) {
  return bookings.list().some(booking => booking.roomId === roomId);
}

module.exports = { rooms, users, bookings, roomNumberInUse, hasRoomBookings };
