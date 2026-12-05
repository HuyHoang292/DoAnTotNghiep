// Gom các controller của quản trị viên (đã tách theo nhóm chức năng trong thư mục admin/)
module.exports = {
  ...require('./admin/statsController'),
  ...require('./admin/usersController'),
  ...require('./admin/officersController'),
};
